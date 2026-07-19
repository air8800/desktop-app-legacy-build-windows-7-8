const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const oldLogic = `      if (!syncedWaJobsRef.current.has(wj.id)) {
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
          } else {
            console.log(\`✅ Synced WhatsApp job \${wj.id} to Supabase\`);
            if (result.data?.id) {
              waToSupabaseIdMapRef.current.set(wj.id, result.data.id);
            }
          }
        } catch (err) {
          console.error(\`Error syncing WhatsApp job \${wj.id}:\`, err);
          syncedWaJobsRef.current.delete(wj.id);
        }
      }

      const sbId = waToSupabaseIdMapRef.current.get(wj.id);`;

const newLogic = `      let sbId = waToSupabaseIdMapRef.current.get(wj.id);
      if (!syncedWaJobsRef.current.has(wj.id) || (!sbId && syncedWaJobsRef.current.has(wj.id))) {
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
          } else {
            console.log(\`✅ Synced WhatsApp job \${wj.id} to Supabase\`);
            if (result.data?.id) {
              waToSupabaseIdMapRef.current.set(wj.id, result.data.id);
              sbId = result.data.id;
            }
          }
        } catch (err) {
          console.error(\`Error syncing WhatsApp job \${wj.id}:\`, err);
          syncedWaJobsRef.current.delete(wj.id);
        }
      }`;

code = code.replace(oldLogic, newLogic);
fs.writeFileSync('src/pages/Dashboard.tsx', code);
console.log('Fixed race condition in Dashboard.tsx');
