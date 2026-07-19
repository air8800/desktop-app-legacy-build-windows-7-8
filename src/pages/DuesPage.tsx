import React, { useState, useEffect } from 'react';
import { 
  Users, Plus, ArrowUpRight, ArrowDownRight, 
  MessageSquare, IndianRupee, X, ChevronRight, CheckCircle2,
  Wallet, TrendingUp, TrendingDown, Clock, Search
} from 'lucide-react';
import { 
  getCustomers, createCustomer, 
  getCustomerLedger, createLedgerEntry,
  type Customer, type LedgerEntry 
} from '../utils/supabase';

const DuesPage: React.FC = () => {
  const shopId = localStorage.getItem('shop-id');
  const shopName = localStorage.getItem('shop-info') ? JSON.parse(localStorage.getItem('shop-info')!).name : 'our shop';
  
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [filteredCustomers, setFilteredCustomers] = useState<Customer[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  
  // Modals
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  
  // Ledger
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loadingLedger, setLoadingLedger] = useState(false);

  // Forms
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '' });

  // Notifications
  const [notification, setNotification] = useState<{msg: string, type: 'success'|'error'} | null>(null);

  useEffect(() => {
    if (shopId) {
      loadCustomers();
    } else {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    if (selectedCustomer) {
      loadLedger(selectedCustomer.id);
    }
  }, [selectedCustomer]);

  useEffect(() => {
    if (searchQuery.trim() === '') {
      setFilteredCustomers(customers);
    } else {
      const q = searchQuery.toLowerCase();
      setFilteredCustomers(customers.filter(c => c.name.toLowerCase().includes(q) || c.phone.includes(q)));
    }
  }, [searchQuery, customers]);

  const loadCustomers = async () => {
    if (!shopId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await getCustomers(shopId);
    if (!error && data) {
      setCustomers(data);
    } else if (error) {
      showToast(error.message, 'error');
    }
    setLoading(false);
  };

  const loadLedger = async (customerId: string) => {
    setLoadingLedger(true);
    const { data, error } = await getCustomerLedger(customerId);
    if (!error && data) {
      setLedger(data);
    }
    setLoadingLedger(false);
  };

  const showToast = (msg: string, type: 'success'|'error') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 3000);
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopId || !newCustomer.name || !newCustomer.phone) return;

    const { data, error } = await createCustomer({
      shop_id: shopId,
      name: newCustomer.name,
      phone: newCustomer.phone,
    });

    if (error) {
      console.error("Supabase error:", error);
      showToast('Error adding customer: ' + error.message, 'error');
    } else if (data) {
      setCustomers([...customers, data].sort((a, b) => a.name.localeCompare(b.name)));
      setShowAddCustomer(false);
      setNewCustomer({ name: '', phone: '' });
      showToast('Customer added successfully', 'success');
      // Automatically select the new customer
      setSelectedCustomer(data);
    }
  };

  const handleSendReminder = async () => {
    if (!selectedCustomer) return;
    const message = `Hello ${selectedCustomer.name},\n\nThis is a gentle reminder from *${shopName}*.\n\nYour current outstanding balance is *₹${selectedCustomer.total_due.toFixed(2)}*.\n\nPlease arrange for the payment at your earliest convenience.\n\nThank you!`;
    
    try {
      if (window.electron?.sendWhatsappMessage) {
        const res = await window.electron.sendWhatsappMessage(selectedCustomer.phone, message);
        if (res.success) {
          showToast('Reminder sent via WhatsApp!', 'success');
        } else {
          showToast(res.error || 'Failed to send message. Is WhatsApp connected?', 'error');
        }
      } else {
        showToast('WhatsApp integration is not available.', 'error');
      }
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  // Calculate totals
  const totalOutstanding = customers.reduce((acc, curr) => acc + (curr.total_due > 0 ? curr.total_due : 0), 0);
  const totalAdvance = customers.reduce((acc, curr) => acc + (curr.total_due < 0 ? Math.abs(curr.total_due) : 0), 0);

  return (
    <div className="w-full h-full bg-gradient-to-br from-[#f8f9fa] to-[#e9ecef] dark:from-gray-900 dark:to-gray-800 p-6 flex flex-col relative overflow-hidden">
      
      {/* Decorative background blobs */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-400/20 dark:bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-400/20 dark:bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Header section */}
      <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
            Dues
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1 font-medium">
            Manage your shop's credit, payments, and send instant WhatsApp reminders.
          </p>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="flex gap-4 mr-4 bg-white/60 dark:bg-gray-800/60 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/20 dark:border-gray-700/30 shadow-sm">
            <div className="flex flex-col">
              <span className="text-xs text-gray-500 font-medium uppercase tracking-wider">To Receive</span>
              <span className="text-lg font-semibold text-yellow-600">₹{totalOutstanding.toFixed(0)}</span>
            </div>
            <div className="w-px bg-gray-300 dark:bg-gray-700 mx-2" />
            <div className="flex flex-col">
              <span className="text-xs text-gray-500 font-medium uppercase tracking-wider">Advance</span>
              <span className="text-lg font-semibold text-green-600">₹{totalAdvance.toFixed(0)}</span>
            </div>
          </div>
          
          <button
            onClick={() => setShowAddCustomer(true)}
            className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2 px-4 rounded-lg transition-colors flex items-center shadow-sm"
          >
            <Plus className="w-5 h-5 mr-2" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {notification && (
        <div className={`fixed top-4 right-4 z-[100] p-4 rounded-xl flex items-center shadow-lg backdrop-blur-md transform transition-all animate-in slide-in-from-top-4 ${
          notification.type === 'success' 
            ? 'bg-green-100/90 text-green-800 border border-green-200 dark:bg-green-900/40 dark:text-green-300 dark:border-green-800' 
            : 'bg-red-100/90 text-red-800 border border-red-200 dark:bg-red-900/40 dark:text-red-300 dark:border-red-800'
        }`}>
          <CheckCircle2 className="w-5 h-5 mr-3 shrink-0" />
          <span className="font-medium">{notification.msg}</span>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0 relative z-10">
        
        {/* Left Sidebar: Customers List */}
        <div className="w-full lg:w-1/3 flex flex-col bg-white/70 dark:bg-gray-800/70 backdrop-blur-xl rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.2)] border border-white/40 dark:border-gray-700/50 overflow-hidden transition-all">
          
          <div className="p-5 border-b border-gray-100 dark:border-gray-700/50 bg-white/40 dark:bg-gray-800/40 backdrop-blur-md">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
              <input 
                type="text" 
                placeholder="Search customers..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50/50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl text-gray-800 dark:text-gray-200 focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/50 transition-all placeholder-gray-400"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
            {loading ? (
              <div className="flex flex-col items-center justify-center h-full text-gray-400 space-y-3">
                <div className="w-8 h-8 border-3 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
                <p className="font-medium">Loading customers...</p>
              </div>
            ) : filteredCustomers.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-gray-400 p-6 text-center space-y-3 opacity-70">
                <Users className="w-12 h-12 mb-2 stroke-1" />
                <p className="font-medium">{searchQuery ? 'No customers found' : 'No customers yet'}</p>
                {!searchQuery && <p className="text-sm">Add your first customer to start maintaining a ledger.</p>}
              </div>
            ) : (
              filteredCustomers.map(customer => {
                const isSelected = selectedCustomer?.id === customer.id;
                const isOwed = customer.total_due > 0;
                
                return (
                  <button
                    key={customer.id}
                    onClick={() => setSelectedCustomer(customer)}
                    className={`w-full text-left p-4 rounded-2xl transition-all duration-300 flex items-center justify-between group ${
                      isSelected 
                        ? 'bg-blue-50 dark:bg-blue-900/20 shadow-sm border border-blue-100 dark:border-blue-800/50' 
                        : 'bg-transparent hover:bg-white dark:hover:bg-gray-700/50 hover:shadow-sm border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div>
                        <h3 className={`font-medium text-gray-900 dark:text-white`}>
                          {customer.name}
                        </h3>
                        <p className={`text-xs text-gray-500 dark:text-gray-400`}>
                          {customer.phone}
                        </p>
                      </div>
                    </div>
                    <div className="text-right flex flex-col items-end">
                      <p className={`font-semibold tracking-tight ${
                        isOwed ? 'text-yellow-600 dark:text-yellow-400' : 'text-green-600 dark:text-green-400'
                      }`}>
                        ₹{Math.abs(customer.total_due).toFixed(0)}
                      </p>
                      <span className={`text-[10px] font-semibold uppercase tracking-wider text-gray-400`}>
                        {isOwed ? 'Due' : customer.total_due < 0 ? 'Advance' : 'Settled'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Area: Ledger View */}
        <div className="w-full lg:w-2/3 flex flex-col bg-white/70 dark:bg-gray-800/70 backdrop-blur-xl rounded-3xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.2)] border border-white/40 dark:border-gray-700/50 overflow-hidden relative">
          
          {selectedCustomer ? (
            <>
              {/* Customer Header */}
              <div className="p-6 md:p-8 border-b border-gray-100 dark:border-gray-700/50 bg-white/40 dark:bg-gray-800/40 backdrop-blur-md flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg flex items-center justify-center text-2xl font-semibold text-white border-2 border-white/20">
                    {selectedCustomer.name.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <h2 className="text-2xl font-semibold text-gray-900 dark:text-white tracking-tight">{selectedCustomer.name}</h2>
                    <div className="flex items-center text-sm font-medium text-gray-500 mt-1 bg-gray-100 dark:bg-gray-700/50 px-2.5 py-1 rounded-full w-fit">
                      <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
                      {selectedCustomer.phone}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-end p-4 bg-white/60 dark:bg-gray-900/40 rounded-2xl shadow-sm border border-white/40 dark:border-gray-700/30">
                  <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-widest mb-1">Net Balance</span>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-2xl font-bold tracking-tight ${selectedCustomer.total_due > 0 ? 'text-yellow-600 dark:text-yellow-400' : selectedCustomer.total_due < 0 ? 'text-green-600 dark:text-green-400' : 'text-gray-800 dark:text-gray-200'}`}>
                      ₹{Math.abs(selectedCustomer.total_due).toFixed(2)}
                    </span>
                    <span className={`text-sm font-semibold uppercase ${selectedCustomer.total_due > 0 ? 'text-yellow-500' : selectedCustomer.total_due < 0 ? 'text-green-500' : 'text-gray-400'}`}>
                      {selectedCustomer.total_due > 0 ? 'Due' : selectedCustomer.total_due < 0 ? 'Adv' : ''}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="p-6 border-b border-gray-100 dark:border-gray-700/50 bg-gray-50/30 dark:bg-gray-800/20">

                <button
                  onClick={handleSendReminder}
                  disabled={selectedCustomer.total_due <= 0}
                  className="group relative flex flex-col items-center justify-center p-4 bg-white dark:bg-gray-700 rounded-2xl shadow-sm hover:shadow-md hover:-translate-y-1 transition-all border border-blue-100 dark:border-blue-900/30 overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:transform-none disabled:hover:shadow-sm"
                >
                  <div className="absolute inset-0 bg-gradient-to-b from-blue-50/50 to-transparent dark:from-blue-900/10 opacity-0 group-hover:opacity-100 transition-opacity" />
                  <div className="w-12 h-12 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full flex items-center justify-center mb-2 shadow-inner">
                    <MessageSquare className="w-6 h-6" />
                  </div>
                  <span className="font-semibold text-gray-800 dark:text-gray-200 text-sm">Send Reminder</span>
                  <span className="text-xs text-gray-500 font-medium">Via WhatsApp</span>
                </button>
              </div>

              {/* Transactions List */}
              <div className="flex-1 overflow-y-auto bg-white/20 dark:bg-gray-900/20 p-6 custom-scrollbar relative">
                <h3 className="font-bold text-gray-900 dark:text-white mb-4 flex items-center">
                  <Clock className="w-5 h-5 mr-2 text-gray-400" />
                  Transaction History
                </h3>
                
                {loadingLedger ? (
                  <div className="flex justify-center items-center py-12">
                    <div className="w-8 h-8 border-3 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
                  </div>
                ) : ledger.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-gray-400 opacity-60">
                    <Wallet className="w-16 h-16 mb-4 stroke-1" />
                    <p className="text-lg font-medium">No transactions yet.</p>
                    <p className="text-sm mt-1">Add a credit or payment to get started.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {ledger.map(entry => {
                      const isCredit = entry.type === 'CREDIT';
                      return (
                        <div key={entry.id} className="bg-white dark:bg-gray-800 rounded-2xl p-4 shadow-sm border border-gray-100 dark:border-gray-700/50 flex justify-between items-center hover:shadow-md transition-shadow">
                          <div className="flex items-center gap-4">
                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                              isCredit ? 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-500' : 'bg-green-50 dark:bg-green-900/20 text-green-500'
                            }`}>
                              {isCredit ? <ArrowUpRight className="w-6 h-6" /> : <ArrowDownRight className="w-6 h-6" />}
                            </div>
                            <div>
                              <p className="font-semibold text-gray-900 dark:text-white text-[15px]">
                                {isCredit ? 'Credit Given' : 'Payment Received'}
                              </p>
                              <div className="flex items-center text-xs text-gray-500 dark:text-gray-400 mt-0.5 space-x-2">
                                <span>{new Date(entry.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
                                <span>•</span>
                                <span>{new Date(entry.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
                              </div>
                              {entry.note && (
                                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1.5 font-medium bg-gray-50 dark:bg-gray-900/50 px-2.5 py-1 rounded-md inline-block">
                                  "{entry.note}"
                                </p>
                              )}
                            </div>
                          </div>
                          <div className={`text-xl font-bold tracking-tight ${isCredit ? 'text-yellow-600 dark:text-yellow-400' : 'text-green-600 dark:text-green-400'}`}>
                            {isCredit ? '+' : '-'}₹{entry.amount.toFixed(0)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-gray-400 p-8 opacity-70">
              <div className="w-24 h-24 bg-gray-100 dark:bg-gray-800 rounded-full flex items-center justify-center mb-6 shadow-inner">
                <Users className="w-12 h-12 text-gray-300 dark:text-gray-600" />
              </div>
              <h2 className="text-2xl font-bold text-gray-600 dark:text-gray-300 mb-2">No Customer Selected</h2>
              <p className="text-center max-w-md">Select a customer from the sidebar or add a new one to start tracking their dues and payments.</p>
            </div>
          )}
        </div>
      </div>

      {/* Modern Add Customer Modal */}
      {showAddCustomer && (
        <div className="fixed inset-0 bg-gray-900/40 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/50 dark:border-gray-700/50 w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="px-6 py-5 border-b border-gray-100 dark:border-gray-700/50 flex justify-between items-center bg-white/50 dark:bg-gray-800/50">
              <h3 className="text-xl font-semibold text-gray-900 dark:text-white flex items-center">
                <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/30 text-blue-600 rounded-full flex items-center justify-center mr-3">
                  <Plus className="w-5 h-5" />
                </div>
                Add Customer
              </h3>
              <button onClick={() => setShowAddCustomer(false)} className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddCustomer} className="p-6 space-y-5">
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1.5 ml-1">Customer Name</label>
                <input
                  type="text"
                  required
                  value={newCustomer.name}
                  onChange={e => setNewCustomer({...newCustomer, name: e.target.value})}
                  className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-900/50 border-2 border-gray-100 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white focus:border-blue-500 focus:ring-0 transition-colors font-medium outline-none"
                  placeholder="e.g. Rahul Sharma"
                />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-1.5 ml-1">WhatsApp Number</label>
                <div className="relative">
                  <input
                    type="tel"
                    required
                    value={newCustomer.phone}
                    onChange={e => setNewCustomer({...newCustomer, phone: e.target.value})}
                    className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-900/50 border-2 border-gray-100 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white focus:border-blue-500 focus:ring-0 transition-colors font-medium outline-none"
                    placeholder="919876543210"
                  />
                </div>
                <p className="text-xs text-gray-500 mt-2 ml-1 font-medium">Include country code without '+' (e.g., 91 for India)</p>
              </div>
              <div className="pt-4 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(false)}
                  className="flex-1 py-3 text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-xl font-bold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 text-white bg-blue-600 hover:bg-blue-700 rounded-xl font-bold transition-colors"
                >
                  Save Customer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}



    </div>
  );
};

export default DuesPage;
