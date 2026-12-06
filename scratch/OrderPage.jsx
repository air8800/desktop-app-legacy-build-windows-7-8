import React, { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { getShopInfo, getShopPricing, calculateOrderCost, uploadFile, submitPrintJob, formatCurrency, updatePaymentStatus } from '../utils/supabase'
import PDFPageSelector from '../components/PDFPageSelector'
import PDFEditor from '../components/PDFEditor'
import ImageEditor from '../components/ImageEditor'
import { PDFDocument } from 'pdf-lib'
import { Edit, FileText, Image as ImageIcon } from 'lucide-react'

const OrderPage = () => {
  const { shopId } = useParams()
  const navigate = useNavigate()
  const [shop, setShop] = useState(null)
  const [pricing, setPricing] = useState([])
  const [availablePaperSizes, setAvailablePaperSizes] = useState(['A4'])
  const [orderData, setOrderData] = useState({
    file: null,
    filename: '',
    selectedPages: [],
    copies: 1,
    paperSize: 'A4',
    colorMode: 'BW',
    printType: 'Single',
    customerName: '',
    customerEmail: '',
    customerPhone: ''
  })
  const [costInfo, setCostInfo] = useState({ cost: 0 })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showEditor, setShowEditor] = useState(false)
  const [editorType, setEditorType] = useState(null) // 'pdf' or 'image'
  const [pageToEditIndex, setPageToEditIndex] = useState(0)
  const [showPageEditPopup, setShowPageEditPopup] = useState(false)

  // Add error boundary state
  const [editorError, setEditorError] = useState(null)

  useEffect(() => {
    loadShopData()
  }, [shopId])

  useEffect(() => {
    if (pricing.length > 0) {
      calculateCost()
    }
  }, [orderData.copies, orderData.paperSize, orderData.colorMode, orderData.printType, pricing])

  const loadShopData = async () => {
    try {
      setLoading(true)
      setError(null)
      
      // Load shop info and pricing in parallel
      const [shopResult, pricingResult] = await Promise.all([
        getShopInfo(shopId),
        getShopPricing(shopId)
      ])
      
      if (shopResult.error) {
        throw new Error('Failed to load shop: ' + shopResult.error.message)
      }
      
      if (!shopResult.data) {
        throw new Error('Shop not found or inactive')
      }
      
      setShop(shopResult.data)
      
      if (pricingResult.error) {
        console.warn('⚠️ Warning: Failed to load pricing:', pricingResult.error)
        // Continue anyway, we'll show a message to the user
      }
      
      if (pricingResult.data && pricingResult.data.length > 0) {
        setPricing(pricingResult.data)
        
        // Extract available paper sizes from pricing
        const sizes = [...new Set(pricingResult.data.map(config => config.paper_size))]
        if (sizes.length > 0) {
          setAvailablePaperSizes(sizes)
          setOrderData(prev => ({
            ...prev,
            paperSize: sizes[0] // Set first available size as default
          }))
        }
      } else {
        console.warn('⚠️ No pricing configurations found for this shop')
      }
      
    } catch (error) {
      console.error('❌ Error loading shop data:', error)
      setError(error.message)
    } finally {
      setLoading(false)
    }
  }

  const calculateCost = async () => {
    if (!orderData.paperSize || !orderData.colorMode || !orderData.printType) {
      return
    }
    
    const result = await calculateOrderCost(shopId, {
      paperSize: orderData.paperSize,
      colorMode: orderData.colorMode,
      printType: orderData.printType,
      copies: orderData.copies
    })
    
    setCostInfo(result)
  }

  const handleFileChange = (file) => {
    if (file) {
      console.log('📁 File selected:', file.name, 'Type:', file.type, 'Size:', file.size)
      setOrderData(prev => ({
        ...prev,
        file,
        filename: file.name,
        selectedPages: [] // Reset page selection when new file is uploaded
      }))
      setShowEditor(false) // Close editor when new file is selected
    }
  }

  const handleDrag = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileChange(e.dataTransfer.files[0])
    }
  }

  const handlePagesSelected = (pages) => {
    setOrderData(prev => ({
      ...prev,
      selectedPages: pages
    }))
  }

  const handleEditFile = () => {
    if (!orderData.file) return
    
    try {
      setEditorError(null)
      setPageToEditIndex(0) // Start with first page
      
      if (orderData.file.type === 'application/pdf') {
        setEditorType('pdf')
      } else if (orderData.file.type.startsWith('image/')) {
        setEditorType('image')
      }
      setShowEditor(true)
    } catch (error) {
      console.error('❌ Error opening editor:', error)
      setEditorError('Failed to open editor: ' + error.message)
    }
  }

  const handleEditPage = (pageIndex) => {
    // This opens the individual page edit popup directly
    setPageToEditIndex(pageIndex)
    setShowPageEditPopup(true)
  }
  const handleSaveEdits = (editedFile) => {
    try {
      setOrderData(prev => ({
        ...prev,
        file: editedFile,
        filename: editedFile.name,
        selectedPages: [] // Reset page selection for edited file
      }))
      setShowEditor(false)
      setShowPageEditPopup(false)
      setEditorType(null)
      setEditorError(null)
      
      // Force re-render of PDF preview to show updated thumbnails
      setTimeout(() => {
        // This will trigger PDFPageSelector to reload with the new file
        const event = new Event('fileUpdated')
        window.dispatchEvent(event)
      }, 100)
      
    } catch (error) {
      console.error('❌ Error saving edits:', error)
      setEditorError('Failed to save edits: ' + error.message)
    }
  }

  const handleCancelEdit = () => {
    setShowEditor(false)
    setShowPageEditPopup(false)
    setEditorType(null)
    setEditorError(null)
  }

  const processSelectedPages = async (originalFile, selectedPages) => {
    try {
      if (!selectedPages || selectedPages.length === 0) {
        throw new Error('No pages selected')
      }

      // If all pages are selected, return original file
      const arrayBuffer = await originalFile.arrayBuffer()
      const pdfDoc = await PDFDocument.load(arrayBuffer)
      const totalPages = pdfDoc.getPageCount()
      
      if (selectedPages.length === totalPages && 
          selectedPages.every((page, index) => page === index + 1)) {
        console.log('✅ All pages selected, using original file')
        return originalFile
      }

      console.log(`📄 Processing ${selectedPages.length} selected pages from ${totalPages} total pages`)
      
      // Remove unselected pages (in reverse order to maintain indices)
      const pagesToRemove = []
      for (let i = 1; i <= totalPages; i++) {
        if (!selectedPages.includes(i)) {
          pagesToRemove.push(i - 1) // Convert to 0-based index
        }
      }
      
      // Remove pages in reverse order
      pagesToRemove.reverse().forEach(pageIndex => {
        pdfDoc.removePage(pageIndex)
      })
      
      const modifiedPdfBytes = await pdfDoc.save()
      const modifiedFile = new File([modifiedPdfBytes], originalFile.name, {
        type: 'application/pdf'
      })
      
      console.log('✅ PDF processed successfully')
      return modifiedFile
      
    } catch (error) {
      console.error('❌ Error processing PDF pages:', error)
      throw new Error('Failed to process selected pages: ' + error.message)
    }
  }

  const handleSubmitOrder = async () => {
    if (!orderData.file || !orderData.customerName) {
      alert('Please fill all required fields')
      return
    }
    
    // Check if PDF has pages selected
    if (orderData.file.type === 'application/pdf' && orderData.selectedPages.length === 0) {
      alert('Please select at least one page to print')
      return
    }

    setIsSubmitting(true)

    try {
      // 1. Process file (handle page selection for PDFs)
      let fileToUpload = orderData.file
      
      if (orderData.file.type === 'application/pdf' && orderData.selectedPages.length > 0) {
        console.log('📄 Processing PDF with selected pages:', orderData.selectedPages)
        fileToUpload = await processSelectedPages(orderData.file, orderData.selectedPages)
      }
      
      // 2. Upload processed file
      const fileResult = await uploadFile(fileToUpload, shopId)
      if (fileResult.error) throw new Error(fileResult.error.message || 'File upload failed')

      // 3. Submit order
      const jobData = {
        shop_id: shopId,
        filename: orderData.filename,
        file_url: fileResult.data.publicUrl,
        copies: orderData.copies,
        paper_size: orderData.paperSize,
        color_mode: orderData.colorMode,
        print_type: orderData.printType,
        customer_name: orderData.customerName,
        customer_email: orderData.customerEmail || null,
        customer_phone: orderData.customerPhone || null,
        total_cost: costInfo.cost
      }

      const jobResult = await submitPrintJob(jobData)
      if (jobResult.error) throw new Error(jobResult.error.message || 'Failed to submit order')

      // 4. Automatically mark payment as paid (skip payment confirmation)
      const paymentResult = await updatePaymentStatus(jobResult.data.id, 'paid')
      if (paymentResult.error) {
        console.warn('⚠️ Warning: Could not auto-confirm payment:', paymentResult.error.message)
        // Continue anyway - the order was created successfully
      }

      // 5. Redirect directly to status page
      navigate(`/status/${jobResult.data.id}`)

    } catch (error) {
      console.error('❌ Error submitting order:', error)
      alert('Failed to submit order: ' + error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading shop information...</p>
          <p className="text-sm text-gray-500 mt-2">Fetching pricing data...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center max-w-md mx-auto p-6">
          <div className="text-red-500 text-6xl mb-4">⚠️</div>
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Error Loading Shop</h1>
          <p className="text-gray-600 mb-6">{error}</p>
          <button
            onClick={loadShopData}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    )
  }

  if (!shop) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">Shop Not Found</h1>
          <p className="text-gray-600">The shop you're looking for doesn't exist or is not active.</p>
        </div>
      </div>
    )
  }

  // Error boundary for editor
  if (editorError) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="max-w-2xl mx-auto px-4 py-8">
          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="text-center py-20">
              <div className="text-red-500 text-6xl mb-4">⚠️</div>
              <h3 className="text-2xl font-bold text-gray-900 mb-4">Editor Error</h3>
              <p className="text-gray-600 mb-8">{editorError}</p>
              <div className="flex gap-4 justify-center">
                <button
                  onClick={() => setEditorError(null)}
                  className="btn-primary"
                >
                  Try Again
                </button>
                <button
                  onClick={() => navigate(`/shop/${shopId}`)}
                  className="btn-secondary"
                >
                  Go Back
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Show editor if requested
  if ((showEditor && editorType && orderData.file) || showPageEditPopup) {
    return (
      <div className="min-h-screen bg-gray-50">
        <div className="max-w-7xl mx-auto px-4 py-8">
          <div className="mb-6">
            <h1 className="text-2xl font-bold mb-2">
              {showPageEditPopup ? 'Edit PDF Page' : (editorType === 'pdf' ? 'PDF Editor' : 'Image Editor')}
            </h1>
            <p className="text-gray-600">
              {showPageEditPopup ? 'Edit individual page with advanced tools' : `Edit your ${editorType === 'pdf' ? 'PDF document' : 'image'} before printing`}
            </p>
          </div>
          
          {showPageEditPopup ? (
            <PDFEditor
              file={orderData.file}
              initialPageIndex={pageToEditIndex}
              onSave={handleSaveEdits}
              onCancel={handleCancelEdit}
              directPageEdit={true}
            />
          ) : editorType === 'pdf' ? (
            <PDFEditor
              file={orderData.file}
              initialPageIndex={pageToEditIndex}
              onSave={handleSaveEdits}
              onCancel={handleCancelEdit}
            />
          ) : (
            <ImageEditor
              file={orderData.file}
              onSave={handleSaveEdits}
              onCancel={handleCancelEdit}
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h1 className="text-2xl font-bold mb-2">{shop.name}</h1>
          <p className="text-gray-600">{shop.address}</p>
        </div>

        <div className="bg-white rounded-lg shadow-md p-6 space-y-6">
          {/* File Upload */}
          <div>
            <label className="block text-sm font-medium mb-2">Upload Document</label>
            <div
              className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
                dragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300'
              }`}
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
            >
              {orderData.file ? (
                <div>
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
                      {orderData.file.type === 'application/pdf' ? (
                        <FileText className="w-6 h-6 text-green-600" />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-green-600" />
                      )}
                    </div>
                    <div className="flex-1">
                      <p className="text-green-600 font-medium">{orderData.filename}</p>
                      <p className="text-sm text-gray-500">
                        {orderData.file.type === 'application/pdf' ? 'PDF Document' : 'Image File'} • 
                        {(orderData.file.size / 1024 / 1024).toFixed(2)} MB
                      </p>
                    </div>
                  </div>
                  
                  <div className="flex gap-2">
                    <button
                      onClick={handleEditFile}
                      className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-blue-700 transition-colors"
                    >
                      <Edit className="w-4 h-4" />
                      Edit {orderData.file.type === 'application/pdf' ? 'PDF' : 'Image'}
                    </button>
                    <button 
                      onClick={() => setOrderData(prev => ({ ...prev, file: null, filename: '', selectedPages: [] }))}
                      className="text-red-600 text-sm hover:underline px-4 py-2"
                    >
                      Remove file
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <p className="text-gray-600 mb-2">Drag and drop your file here, or</p>
                  <input
                    type="file"
                    onChange={(e) => handleFileChange(e.target.files[0])}
                    accept=".pdf,.doc,.docx,.jpg,.png,.jpeg"
                    className="hidden"
                    id="file-upload"
                  />
                  <label
                    htmlFor="file-upload"
                    className="bg-blue-600 text-white px-4 py-2 rounded cursor-pointer hover:bg-blue-700"
                  >
                    Choose File
                  </label>
                  <p className="text-xs text-gray-500 mt-2">
                    Supported: PDF, Word, Images (JPG, PNG)
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* PDF Page Selection */}
          {orderData.file && orderData.file.type === 'application/pdf' && (
            <PDFPageSelector
              file={orderData.file}
              selectedPages={orderData.selectedPages}
              onPagesSelected={handlePagesSelected}
              onEditPage={handleEditPage}
            />
          )}

          {/* Print Options */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-2">Copies</label>
              <input
                type="number"
                min="1"
                max="1000"
                value={orderData.copies}
                onChange={(e) => setOrderData(prev => ({ ...prev, copies: parseInt(e.target.value) || 1 }))}
                className="w-full p-3 border rounded-lg"
              />
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Paper Size</label>
              <select
                value={orderData.paperSize}
                onChange={(e) => setOrderData(prev => ({ ...prev, paperSize: e.target.value }))}
                className="w-full p-3 border rounded-lg"
              >
                {availablePaperSizes.map(size => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Color</label>
              <select
                value={orderData.colorMode}
                onChange={(e) => setOrderData(prev => ({ ...prev, colorMode: e.target.value }))}
                className="w-full p-3 border rounded-lg"
              >
                <option value="BW">Black & White</option>
                <option value="Color">Color</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2">Print Type</label>
              <select
                value={orderData.printType}
                onChange={(e) => setOrderData(prev => ({ ...prev, printType: e.target.value }))}
                className="w-full p-3 border rounded-lg"
              >
                <option value="Single">Single Sided</option>
                <option value="Double">Double Sided</option>
              </select>
            </div>
          </div>

          {/* Customer Info */}
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">Your Name *</label>
              <input
                type="text"
                value={orderData.customerName}
                onChange={(e) => setOrderData(prev => ({ ...prev, customerName: e.target.value }))}
                className="w-full p-3 border rounded-lg"
                required
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-2">Email (Optional)</label>
                <input
                  type="email"
                  value={orderData.customerEmail}
                  onChange={(e) => setOrderData(prev => ({ ...prev, customerEmail: e.target.value }))}
                  className="w-full p-3 border rounded-lg"
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Phone Number</label>
                <input
                  type="tel"
                  value={orderData.customerPhone}
                  onChange={(e) => setOrderData(prev => ({ ...prev, customerPhone: e.target.value }))}
                  className="w-full p-3 border rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Cost Display */}
          {costInfo.cost > 0 ? (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex justify-between items-center mb-2">
                <span className="text-lg font-medium">Total Cost:</span>
                <span className="text-2xl font-bold text-blue-600">
                  {formatCurrency(costInfo.cost)}
                </span>
              </div>
              
              {costInfo.appliedTier && (
                <div className="text-sm text-green-600">
                  <p>✓ Bulk discount applied: {costInfo.appliedTier.name}</p>
                  <p>You save: {formatCurrency(costInfo.savings)}</p>
                </div>
              )}
              
              <div className="text-sm text-gray-600 mt-2">
                <p>Price per page: {formatCurrency(costInfo.pricePerPage)}</p>
                <p>{orderData.copies} copies × {formatCurrency(costInfo.pricePerPage)} = {formatCurrency(costInfo.cost)}</p>
              </div>
            </div>
          ) : (
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
              <p className="text-yellow-800">
                {pricing.length === 0 
                  ? "This shop hasn't set up pricing yet. Please contact them directly."
                  : `No pricing found for ${orderData.paperSize} ${orderData.colorMode} ${orderData.printType}. Try a different combination.`
                }
              </p>
            </div>
          )}

          {/* Submit Button */}
          <button
            onClick={handleSubmitOrder}
            disabled={
              isSubmitting || 
              !orderData.file || 
              !orderData.customerName || 
              costInfo.cost <= 0 ||
              (orderData.file?.type === 'application/pdf' && orderData.selectedPages.length === 0)
            }
            className="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting ? 'Submitting Order...' : 'Submit Order'}
          </button>
          
          {costInfo.cost <= 0 && pricing.length > 0 && (
            <p className="text-sm text-red-600 text-center">
              Please select a valid combination of paper size, color mode, and print type
            </p>
          )}
          
          {orderData.file?.type === 'application/pdf' && orderData.selectedPages.length === 0 && (
            <p className="text-sm text-red-600 text-center">
              Please select at least one page to print from the PDF
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

export default OrderPage