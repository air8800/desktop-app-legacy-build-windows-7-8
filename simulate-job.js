const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const supabaseUrl = 'https://nnqqdlrarfdjmyjsxxrw.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXFkbHJhcmZkam15anN4eHJ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDcwMDI2MDQsImV4cCI6MjA2MjU3ODYwNH0.5E4Mbxtl4VlsKk71o6usEfwGjpHAaE9QAegL9LYYsWw';
const supabase = createClient(supabaseUrl, supabaseKey);

async function simulate() {
  const { data: shops } = await supabase.from('shops').select('id').limit(1);
  if (!shops || shops.length === 0) return console.log('No shops found');
  const shopId = shops[0].id;
  
  const mockId = crypto.randomUUID();
  
  const { data, error } = await supabase.from('print_jobs').insert([{
    id: mockId,
    shop_id: shopId,
    filename: 'Sample_Image_From_AI.jpg',
    file_url: '__whatsapp__',
    copies: 1,
    paper_size: 'A4',
    color_mode: 'Color',
    print_type: 'Single',
    pages_per_sheet: 1,
    customer_name: 'AI Simulation',
    customer_phone: '919999999999',
    total_cost: 2,
    payment_status: 'pending',
    job_status: 'pending',
    has_edits: false,
    order_identification: 'ON_PAGE'
  }]).select('id');
  
  if (error) console.error(error);
  else console.log('✅ Created Job ID:', data[0].id);
  
  // Calculate cost and print trampoline link
  let basePrice = 2; // Default
  const { data: configs } = await supabase.from('printer_configs').select('*').eq('shop_id', shopId);
  if (configs && configs.length > 0) {
      let config = configs.find(c => c.paper_size === 'A4' && c.color_mode === 'Color' && c.print_type === 'Single');
      if (!config) config = configs[0];
      basePrice = config.base_price || 2;
  }
  
  const cost = basePrice * 4 * 1;
  const redirectUrl = `https://printget.in/api/wa-pay?jobId=${mockId}`;
  
  console.log(`✅ Calculation Complete: Rs ${cost.toFixed(2)}\n\nTo start printing instantly, please tap here to pay securely:\n${redirectUrl}`);
}
simulate();
