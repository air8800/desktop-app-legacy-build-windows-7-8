import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { getAllActiveShops, testConnection, runDatabaseDiagnostics } from '../utils/supabase'
import { 
  Printer, Search, Store, Clock, Star, MapPin, Phone, 
  ArrowRight, Zap, Shield, Users, CheckCircle, Sparkles,
  TrendingUp, Award, Globe, Wifi, AlertTriangle, RefreshCw
} from 'lucide-react'

const HomePage = () => {
  const [shops, setShops] = useState([])
  const [recentShops, setRecentShops] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [connectionStatus, setConnectionStatus] = useState({ tested: false, success: false, details: null })
  const [diagnostics, setDiagnostics] = useState(null)
  const [showDiagnostics, setShowDiagnostics] = useState(false)

  useEffect(() => {
    loadShops()
    loadRecentShops()
  }, [])

  const loadShops = async () => {
    try {
      setLoading(true)
      setError(null)
      
      console.log('🔍 Starting shop loading process...')
      
      // Test connection first with detailed diagnostics
      const connection = await testConnection()
      setConnectionStatus({ 
        tested: true, 
        success: connection.success, 
        details: connection 
      })
      
      if (!connection.success) {
        throw new Error(`Database connection failed: ${connection.error}`)
      }
      
      console.log('✅ Connection successful, loading shops...')
      
      // Load shops
      const { data, error } = await getAllActiveShops()
      
      if (error) {
        throw new Error(`Failed to load shops: ${error.message}`)
      }
      
      console.log('✅ Shops loaded successfully:', data?.length || 0)
      setShops(data || [])
      
      // If no shops found, run diagnostics
      if (!data || data.length === 0) {
        console.log('⚠️ No shops found, running diagnostics...')
        const diagnosticResults = await runDatabaseDiagnostics()
        setDiagnostics(diagnosticResults)
        setShowDiagnostics(true)
      }
      
    } catch (error) {
      console.error('❌ Error loading shops:', error)
      setError(error.message)
      
      // Run diagnostics on error
      try {
        const diagnosticResults = await runDatabaseDiagnostics()
        setDiagnostics(diagnosticResults)
      } catch (diagError) {
        console.error('❌ Diagnostics failed:', diagError)
      }
    } finally {
      setLoading(false)
    }
  }

  const loadRecentShops = () => {
    try {
      const recent = JSON.parse(localStorage.getItem('recentShops') || '[]')
      setRecentShops(recent)
    } catch (error) {
      console.error('❌ Error loading recent shops:', error)
    }
  }

  const handleRunDiagnostics = async () => {
    setShowDiagnostics(true)
    try {
      const results = await runDatabaseDiagnostics()
      setDiagnostics(results)
    } catch (error) {
      console.error('❌ Diagnostics failed:', error)
    }
  }

  const filteredShops = shops.filter(shop => 
    shop.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    shop.address.toLowerCase().includes(searchTerm.toLowerCase())
  )

  const features = [
    {
      icon: Zap,
      title: "Lightning Fast",
      description: "Get your documents printed in under 15 minutes"
    },
    {
      icon: Shield,
      title: "Secure & Private",
      description: "Your files are encrypted and auto-deleted after printing"
    },
    {
      icon: Globe,
      title: "Wide Network",
      description: "Access hundreds of print shops across the city"
    },
    {
      icon: Award,
      title: "Quality Guaranteed",
      description: "Professional printing with satisfaction guarantee"
    }
  ]

  const stats = [
    { number: "50K+", label: "Documents Printed", icon: Printer },
    { number: "500+", label: "Happy Customers", icon: Users },
    { number: "25+", label: "Partner Shops", icon: Store },
    { number: "99.9%", label: "Uptime", icon: TrendingUp }
  ]

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50">
      {/* Hero Section */}
      <div className="relative overflow-hidden">
        {/* Background Pattern */}
        <div className="absolute inset-0 opacity-30">
          <div className="absolute inset-0 bg-gradient-to-r from-blue-600/10 to-purple-600/10" />
          <div className="absolute inset-0" style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%239C92AC' fill-opacity='0.1'%3E%3Ccircle cx='30' cy='30' r='2'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`,
          }} />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 py-20 sm:py-32">
          <div className="text-center animate-fadeInUp">
            {/* Badge */}
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-white/80 backdrop-blur-sm rounded-full border border-blue-200/50 mb-8">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span className="text-sm font-medium text-blue-700">Trusted by 50,000+ users</span>
            </div>

            {/* Main Heading */}
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold text-gray-900 mb-6 leading-tight">
              Print Anywhere,
              <span className="gradient-text block">Anytime</span>
            </h1>
            
            <p className="text-xl sm:text-2xl text-gray-600 max-w-3xl mx-auto mb-12 leading-relaxed">
              Connect with local print shops instantly. Upload, customize, and collect your documents 
              with our seamless printing network.
            </p>

            {/* Search Bar */}
            <div className="max-w-2xl mx-auto mb-12">
              <div className="relative group">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                  <Search className="h-6 w-6 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
                </div>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search print shops by name or location..."
                  className="w-full pl-12 pr-6 py-4 text-lg bg-white/90 backdrop-blur-sm border border-gray-200/50 rounded-2xl shadow-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-300 placeholder-gray-400"
                />
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-blue-600/20 to-purple-600/20 opacity-0 group-focus-within:opacity-100 transition-opacity duration-300 pointer-events-none" />
              </div>
            </div>

            {/* CTA Buttons */}
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <button className="btn-primary text-lg px-8 py-4">
                Find Print Shops
                <ArrowRight className="w-5 h-5 ml-2" />
              </button>
              <button className="btn-secondary text-lg px-8 py-4">
                How it Works
              </button>
            </div>
          </div>
        </div>

        {/* Floating Elements */}
        <div className="absolute top-20 left-10 w-20 h-20 bg-blue-500/10 rounded-full animate-float" />
        <div className="absolute top-40 right-20 w-16 h-16 bg-purple-500/10 rounded-full animate-float" style={{ animationDelay: '2s' }} />
        <div className="absolute bottom-20 left-1/4 w-12 h-12 bg-indigo-500/10 rounded-full animate-float" style={{ animationDelay: '4s' }} />
      </div>

      {/* Stats Section */}
      <div className="py-16 bg-white/50 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
            {stats.map((stat, index) => (
              <div key={index} className="text-center animate-slideInRight" style={{ animationDelay: `${index * 0.1}s` }}>
                <div className="feature-icon mx-auto mb-4">
                  <stat.icon className="w-6 h-6" />
                </div>
                <div className="text-3xl font-bold text-gray-900 mb-2">{stat.number}</div>
                <div className="text-gray-600 font-medium">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-16">
        {/* Connection Status */}
        {connectionStatus.tested && (
          <div className={`glass-card p-6 mb-8 animate-fadeInUp ${
            connectionStatus.success 
              ? 'border-green-200 bg-green-50/80' 
              : 'border-red-200 bg-red-50/80'
          }`}>
            <div className="flex items-center gap-3 mb-4">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                connectionStatus.success 
                  ? 'bg-green-100' 
                  : 'bg-red-100'
              }`}>
                {connectionStatus.success ? (
                  <CheckCircle className="w-6 h-6 text-green-600" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-red-600" />
                )}
              </div>
              <div className="flex-1">
                <h3 className={`text-lg font-bold ${
                  connectionStatus.success ? 'text-green-800' : 'text-red-800'
                }`}>
                  {connectionStatus.success ? 'Database Connected' : 'Connection Error'}
                </h3>
                <p className={connectionStatus.success ? 'text-green-600' : 'text-red-600'}>
                  {connectionStatus.success 
                    ? `Found ${connectionStatus.details?.shopsCount || 0} active shops`
                    : connectionStatus.details?.error || 'Unable to connect to database'
                  }
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={loadShops}
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-blue-700 transition-colors flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  Retry
                </button>
                <button
                  onClick={handleRunDiagnostics}
                  className="bg-gray-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-gray-700 transition-colors"
                >
                  Diagnostics
                </button>
              </div>
            </div>
            
            {/* Show basic connection details */}
            {connectionStatus.details && (
              <div className="text-sm space-y-1 bg-white/50 rounded-lg p-3">
                <div className="flex justify-between">
                  <span>Database URL:</span>
                  <span className="font-mono text-xs">{connectionStatus.details.success ? '✅ Connected' : '❌ Failed'}</span>
                </div>
                {connectionStatus.details.shopsCount !== undefined && (
                  <div className="flex justify-between">
                    <span>Active Shops:</span>
                    <span className="font-medium">{connectionStatus.details.shopsCount}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Diagnostics Panel */}
        {showDiagnostics && diagnostics && (
          <div className="glass-card border-blue-200 bg-blue-50/80 p-6 mb-8 animate-fadeInUp">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-blue-800">Database Diagnostics</h3>
              <button
                onClick={() => setShowDiagnostics(false)}
                className="text-blue-600 hover:text-blue-800"
              >
                ✕
              </button>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
              {Object.entries(diagnostics).map(([key, result]) => (
                <div key={key} className="bg-white/50 rounded-lg p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <div className={`w-3 h-3 rounded-full ${
                      result?.success ? 'bg-green-500' : 'bg-red-500'
                    }`} />
                    <span className="font-medium capitalize">{key.replace(/([A-Z])/g, ' $1')}</span>
                  </div>
                  {result?.error && (
                    <p className="text-red-600 text-xs">{result.error}</p>
                  )}
                  {result?.data && (
                    <p className="text-gray-600 text-xs">
                      {typeof result.data === 'object' ? JSON.stringify(result.data).slice(0, 50) + '...' : result.data}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div className="text-center py-20 animate-fadeInUp">
            <div className="w-16 h-16 bg-gradient-to-r from-blue-600 to-purple-600 rounded-2xl mx-auto mb-6 flex items-center justify-center animate-pulse-glow">
              <Printer className="w-8 h-8 text-white" />
            </div>
            <h3 className="text-2xl font-bold text-gray-900 mb-2">Loading Print Shops</h3>
            <p className="text-gray-600">Connecting to our network of trusted partners...</p>
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="text-center py-20 animate-fadeInUp">
            <div className="w-16 h-16 bg-red-100 rounded-2xl mx-auto mb-6 flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-red-600" />
            </div>
            <h3 className="text-2xl font-bold text-gray-900 mb-4">Unable to Load Shops</h3>
            <p className="text-gray-600 mb-8 max-w-md mx-auto">{error}</p>
            <div className="flex gap-4 justify-center">
              <button
                onClick={loadShops}
                className="btn-primary"
              >
                Try Again
              </button>
              <button
                onClick={handleRunDiagnostics}
                className="btn-secondary"
              >
                Run Diagnostics
              </button>
            </div>
          </div>
        )}

        {/* Recent Shops */}
        {!loading && !error && recentShops.length > 0 && (
          <div className="mb-16 animate-fadeInUp">
            <div className="flex items-center gap-3 mb-8">
              <div className="feature-icon">
                <Clock className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-3xl font-bold text-gray-900">Recently Visited</h2>
                <p className="text-gray-600">Your recent print shop visits</p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {recentShops.map((shop, index) => (
                <Link
                  key={shop.id}
                  to={`/shop/${shop.id}`}
                  className="print-card card-hover animate-slideInRight"
                  style={{ animationDelay: `${index * 0.1}s` }}
                >
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center flex-shrink-0">
                      <Printer className="w-6 h-6 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-lg text-gray-900 mb-1 truncate">{shop.name}</h3>
                      <div className="flex items-center gap-1 text-gray-600 mb-2">
                        <MapPin className="w-4 h-4 flex-shrink-0" />
                        <span className="text-sm truncate">{shop.address}</span>
                      </div>
                      <div className="flex items-center gap-4 text-sm">
                        <div className="flex items-center gap-1">
                          <Star className="w-4 h-4 text-yellow-500" />
                          <span className="text-gray-700">4.8</span>
                        </div>
                        <span className="text-green-600 font-medium">Open</span>
                      </div>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* All Shops */}
        {!loading && !error && (
          <div className="animate-fadeInUp">
            <div className="flex items-center gap-3 mb-8">
              <div className="feature-icon">
                <Store className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-3xl font-bold text-gray-900">All Print Shops</h2>
                <p className="text-gray-600">Discover our network of trusted printing partners</p>
              </div>
            </div>
            
            {filteredShops.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredShops.map((shop, index) => (
                  <Link
                    key={shop.id}
                    to={`/shop/${shop.id}`}
                    className="print-card card-hover animate-slideInRight"
                    style={{ animationDelay: `${index * 0.1}s` }}
                  >
                    <div className="flex items-start gap-4 mb-4">
                      <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-purple-600 rounded-xl flex items-center justify-center flex-shrink-0">
                        <Printer className="w-6 h-6 text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-lg text-gray-900 mb-1">{shop.name}</h3>
                        <div className="flex items-center gap-1 text-gray-600 mb-2">
                          <MapPin className="w-4 h-4 flex-shrink-0" />
                          <span className="text-sm">{shop.address}</span>
                        </div>
                        <div className="flex items-center gap-1 text-blue-600 mb-3">
                          <Phone className="w-4 h-4" />
                          <span className="text-sm font-medium">{shop.phone}</span>
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-1">
                          <Star className="w-4 h-4 text-yellow-500" />
                          <span className="text-sm font-medium text-gray-700">4.8</span>
                        </div>
                        <span className="status-badge bg-green-100 text-green-800">Open</span>
                      </div>
                      <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-blue-600 transition-colors" />
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="text-center py-20 print-card">
                <div className="w-16 h-16 bg-gray-100 rounded-2xl mx-auto mb-6 flex items-center justify-center">
                  <Store className="w-8 h-8 text-gray-400" />
                </div>
                <h3 className="text-2xl font-bold text-gray-900 mb-4">No Shops Found</h3>
                <p className="text-gray-600 mb-8">
                  {searchTerm ? `No shops matching "${searchTerm}"` : 'No shops available at the moment'}
                </p>
                {searchTerm && (
                  <button
                    onClick={() => setSearchTerm('')}
                    className="btn-secondary"
                  >
                    Clear Search
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Features Section */}
        <div className="py-20 animate-fadeInUp">
          <div className="text-center mb-16">
            <h2 className="text-4xl font-bold text-gray-900 mb-4">Why Choose PrintFlow Pro?</h2>
            <p className="text-xl text-gray-600 max-w-3xl mx-auto">
              Experience the future of printing with our innovative platform designed for modern needs
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {features.map((feature, index) => (
              <div 
                key={index} 
                className="text-center print-card card-hover animate-slideInRight"
                style={{ animationDelay: `${index * 0.1}s` }}
              >
                <div className="feature-icon mx-auto mb-6">
                  <feature.icon className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-3">{feature.title}</h3>
                <p className="text-gray-600 leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* CTA Section */}
        <div className="py-20 animate-fadeInUp">
          <div className="glass-card bg-gradient-primary text-white text-center p-12 rounded-3xl">
            <div className="max-w-3xl mx-auto">
              <h2 className="text-4xl font-bold mb-6">Ready to Start Printing?</h2>
              <p className="text-xl mb-8 opacity-90">
                Join thousands of satisfied customers who trust PrintFlow Pro for their printing needs
              </p>
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                <button className="bg-white text-blue-600 font-semibold py-4 px-8 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105">
                  Get Started Now
                </button>
                <button className="border-2 border-white text-white font-semibold py-4 px-8 rounded-xl hover:bg-white hover:text-blue-600 transition-all duration-300">
                  Learn More
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default HomePage