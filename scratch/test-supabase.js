const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = 'https://nnqqdlrarfdjmyjsxxrw.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXFkbHJhcmZkam15anN4eHJ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDcwMDI2MDQsImV4cCI6MjA2MjU3ODYwNH0.5E4Mbxtl4VlsKk71o6usEfwGjpHAaE9QAegL9LYYsWw';
const supabase = createClient(supabaseUrl, supabaseKey);

async function testInsert() {
    const jobId = 'test-job-' + Date.now();
    console.log('Testing insert for job:', jobId);
    
    const { data, error } = await supabase.from('print_jobs').upsert({
        id: jobId,
        shop_id: '1891a9a0-5445-49e9-b143-be5bb01d9826', // user's shop id
        filename: 'test_image.pdf',
        customer_name: 'Test Sender',
        customer_phone: '1234567890',
        file_url: '__whatsapp__',
        job_status: 'pending',
        total_cost: 0,
        total_pages: 1,
        paper_size: 'A4',
        color_mode: 'BW',
        print_type: 'Single',
        copies: 1
    }).select('shop_order_number').single();

    if (error) {
        console.error('Supabase ERROR:', JSON.stringify(error, null, 2));
    } else {
        console.log('Supabase SUCCESS:', data);
    }
}

testInsert();
