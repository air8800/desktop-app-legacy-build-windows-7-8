const fs = require('fs');

const processWaJobsCode = `
  const processWaJobs = (newJobs: any[]) => {
    const activeWaJobs = newJobs.filter((j: any) => j.status === 'READY' || j.status === 'CONFIGURING');
    
    activeWaJobs.forEach(async (wj: any) => {
      const currentShopId = shopIdState || localStorage.getItem('shop-id');
      if (!currentShopId) return;

      if (!syncedWaJobsRef.current.has(wj.id)) {
        try {
          syncedWaJobsRef.current.add(wj.id);

          let isTrustedCustomer = false;
          if (wj.phoneNumber && wj.phoneNumber !== 'Resolving...' && wj.phoneNumber !== 'Hidden Number') {
            const cleanPhone = wj.phoneNumber.replace(/\\D/g, '').slice(-10);
            try {
              const { data: customers } = await supabase
                .from('customers')
                .select('id, phone')
                .eq('shop_id', currentShopId);
                
              if (customers) {
                isTrustedCustomer = customers.some((c: any) => c.phone && c.phone.replace(/\\D/g, '').slice(-10) === cleanPhone);
              }
            } catch (err) {
              console.error('Error checking customer phone:', err);
            }
          }

          const result = await upsertPrintJob({
            id: wj.id,
            shop_id: currentShopId,
            filename: wj.fileName,
            file_url: '__whatsapp__',
            copies: wj.settings?.copies || 1,
            paper_size: (wj.settings?.size && wj.settings.size !== 4 && wj.settings.size !== '4') ? String(wj.settings.size) : 'A4',
            color_mode: (wj.settings?.color === 'color' || wj.settings?.color === 'Color') ? 'Color' : 'BW',
            print_type: (wj.settings?.sides === 'double' || wj.settings?.sides === 'Double') ? 'Double' : 'Single',
            pages_per_sheet: wj.settings?.pages_per_sheet || 1,
            customer_name: wj.sender,
            customer_phone: wj.phoneNumber || 'WhatsApp Contact',
            total_cost: 0,
            payment_status: isTrustedCustomer ? 'paid' : 'pending',
            job_status: 'pending',
            has_edits: wj.status === 'CONFIGURING' || wj.settings?.needsEdit,
            order_identification: 'ON_PAGE'
          });

          if (result.error) {
            console.error(\`❌ Failed to create Supabase job for \${wj.id}:\`, result.error);
            syncedWaJobsRef.current.delete(wj.id);
            return;
          }

          if (result.data?.id) {
            waToSupabaseIdMapRef.current.set(wj.id, result.data.id);
          }

          setDownloadedFilePaths((prev: any) => {
            const next = new Map(prev);
            if (wj.filePath) {
              next.set(wj.id, wj.filePath);
              if (result.data?.id) next.set(result.data.id, wj.filePath);
            }
            return next;
          });

        } catch (err) {
          console.error(\`Error syncing WhatsApp job \${wj.id}:\`, err);
          syncedWaJobsRef.current.delete(wj.id);
        }
      }

      const sbId = waToSupabaseIdMapRef.current.get(wj.id);
      if (sbId) {
        const isReadyForPayment = wj.status === 'READY' && !wj.settings?.needsEdit;
        
        if (isReadyForPayment && !paymentSentRef.current.has(wj.id)) {
          paymentSentRef.current.add(wj.id);
          
          (async () => {
            try {
              let paperSize = 'A4';
              if (wj.settings?.size && wj.settings.size !== 4 && wj.settings.size !== '4') {
                paperSize = String(wj.settings.size);
              }
              const colorMode = (wj.settings?.color === 'color' || wj.settings?.color === 'Color') ? 'Color' : 'BW';
              const sides = (wj.settings?.sides === 'double' || wj.settings?.sides === 'Double') ? 'Double' : 'Single';
              const totalPages = wj.totalPages || 1;
              
              let basePrice = 2;
              const { data: configs } = await getCostConfigs(currentShopId);
              if (configs && configs.length > 0) {
                let config = configs.find((c: any) => 
                  c.paper_size === paperSize &&
                  c.color_mode === colorMode &&
                  c.print_type === sides
                );
                if (!config) config = configs[0];
                basePrice = config.base_price || 2;
              }
              
              const copies = parseInt(wj.settings?.copies) || 1;
              const calculatedCost = wj.total_cost || (basePrice * totalPages * copies);
              
              await updatePrintJob(sbId, {
                copies,
                paper_size: paperSize,
                color_mode: colorMode,
                print_type: sides,
                pages_per_sheet: wj.settings?.pages_per_sheet || 1,
                has_edits: false,
                total_cost: calculatedCost
              });

              if (calculatedCost > 0) {
                console.log(\`[PhonePe] Job \${sbId} calculated cost: Rs \${calculatedCost.toFixed(2)}\`);
                if (window.electron?.sendWaMessage && wj.senderJid) {
                  const redirectUrl = \`https://printget.in/api/wa-pay?jobId=\${wj.id}\`;
                  const msg = \`✅ Calculation Complete: Rs \${calculatedCost.toFixed(2)}\\n\\nTo start printing instantly, please tap here to pay securely:\\n\${redirectUrl}\`;
                  await window.electron.sendWaMessage(wj.senderJid, msg).catch(console.error);
                }
              } else {
                if (window.electron?.sendWaMessage && wj.senderJid) {
                  const msg = \`✅ Calculation Complete: Rs 0.00\\nYour print has been queued for free printing!\`;
                  await window.electron.sendWaMessage(wj.senderJid, msg).catch(console.error);
                }
              }
            } catch (e) {
              console.error('[PhonePe] Payment cost calculation error in Dashboard:', e);
            }
          })();
        }
      }
    });

    const pendingWaJobs = activeWaJobs.filter((wj: any) => !syncedWaJobsRef.current.has(wj.id));
    const convertedWaJobs: PrintJob[] = pendingWaJobs.map((wj: any) => ({
      id: wj.id,
      shop_id: shopIdState || localStorage.getItem('shop-id') || '',
      filename: wj.fileName,
      file_url: '__whatsapp__',
      copies: wj.settings?.copies || 1,
      paper_size: (wj.settings?.size && wj.settings.size !== 4 && wj.settings.size !== '4') ? String(wj.settings.size) : 'A4',
      color_mode: (wj.settings?.color === 'color' || wj.settings?.color === 'Color') ? 'Color' : 'BW',
      print_type: (wj.settings?.sides === 'double' || wj.settings?.sides === 'Double') ? 'Double' : 'Single',
      pages_per_sheet: wj.settings?.pages_per_sheet || 1,
      customer_name: wj.sender,
      customer_phone: wj.phoneNumber || 'WhatsApp Contact',
      total_cost: 0,
      payment_status: 'pending',
      job_status: 'pending',
      has_edits: wj.status === 'CONFIGURING' || wj.settings?.needsEdit,
      order_identification: 'ON_PAGE',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }));

    setWaJobs(convertedWaJobs);
  };

  useEffect(() => {
    if (shopIdState && waJobs.length > 0) {
      processWaJobs(waJobs);
    }
  }, [shopIdState, waJobs]);

  useEffect(() => {
    let unsubscribeWhatsapp: (() => void) | undefined;
    if (window.electron?.onWhatsappJobs) {
      if (window.electron.whatsappGetJobs) {
        window.electron.whatsappGetJobs().then((res: any) => {
          if (res && res.jobs) {
            processWaJobs(res.jobs);
          }
        }).catch(console.error);
      }
      unsubscribeWhatsapp = window.electron.onWhatsappJobs(processWaJobs);
    }
    return () => {
      if (unsubscribeWhatsapp) unsubscribeWhatsapp();
    };
  }, []);
`;

let content = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

// 1. Add states safely
const statesToAdd = `
  const [shopIdState, setShopIdState] = useState<string | null>(localStorage.getItem('shop-id'));
  const [waJobs, setWaJobs] = useState<PrintJob[]>([]);
  const syncedWaJobsRef = useRef<Set<string>>(new Set());
  const waToSupabaseIdMapRef = useRef<Map<string, string>>(new Map());
  const paymentSentRef = useRef<Set<string>>(new Set());
`;
content = content.replace(/const \[appVersion, setAppVersion\] = useState<string>\(''\);/, `const [appVersion, setAppVersion] = useState<string>('');\n${statesToAdd}`);

// 2. Add setShopIdState to loadJobs
content = content.replace(/localStorage\.setItem\('shop-id', shopId\);/, `localStorage.setItem('shop-id', shopId); setShopIdState(shopId);`);
content = content.replace(/\} else \{\s*\}/, `} else { setShopIdState(shopId); }`);
if (!content.includes('} else { setShopIdState')) {
    content = content.replace(/\} catch \(recoverErr\) \{\s*console\.error\('❌ Failed to recover shop-id:', recoverErr\);\s*\}\s*\}/, `} catch (recoverErr) { console.error('❌ Failed to recover shop-id:', recoverErr); } } else { setShopIdState(shopId); }`);
}

// 3. Update JobList render
content = content.replace(/jobs=\{jobs\}/, 'jobs={[...waJobs, ...jobs]}');

// 4. INJECT processWaJobs BEFORE the mount useEffect!
const lines = content.split('\n');
const mountEffectIndex = lines.findIndex(l => l.includes('useEffect(() => {') && lines[lines.indexOf(l) + 1].includes('mountedRef.current = true;'));
if (mountEffectIndex !== -1) {
  lines.splice(mountEffectIndex, 0, processWaJobsCode);
  content = lines.join('\n');
} else {
  console.log("CRITICAL ERROR: mount useEffect not found!");
}

fs.writeFileSync('src/pages/Dashboard.tsx', content);
console.log('Restored perfectly!');
