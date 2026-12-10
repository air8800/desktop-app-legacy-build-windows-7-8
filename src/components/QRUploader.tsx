import React, { useState, useEffect } from 'react';
import { Upload, QrCode, AlertCircle, CheckCircle2 } from 'lucide-react';

const QRUploader: React.FC = () => {
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const loadQRImage = async () => {
      try {
        if (window.electron) {
          const result = await window.electron.getQRImage();
          if (result.success && result.data) {
            const src = String(result.data);
            setQrImage(
              src.startsWith('data:') || src.startsWith('file:')
                ? src
                : `file://${src.replace(/\\/g, '/')}`
            );
          }
        }
      } catch (error) {
        console.error('Error loading QR image:', error);
      }
    };

    loadQRImage();
  }, []);

  const handleUpload = async () => {
    setIsUploading(true);
    setErrorMessage(null);

    try {
      if (window.electron) {
        const result = await window.electron.uploadQRImage();
        if (result.success && result.path) {
          const path = String(result.path);
          setQrImage(
            path.startsWith('data:') || path.startsWith('file:')
              ? path
              : `file://${path.replace(/\\/g, '/')}`
          );
        } else {
          setErrorMessage(result.error || 'Failed to upload QR image');
        }
      } else {
        setErrorMessage('Electron API not available');
      }
    } catch (error) {
      console.error('Error uploading QR image:', error);
      setErrorMessage('An unexpected error occurred');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5 pb-4 border-b border-gray-100 dark:border-gray-700">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg flex items-center justify-center shrink-0">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">Payment QR Code</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              UPI QR displayed on printed payment slips and customer checkout
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleUpload}
          disabled={isUploading}
          className="btn-secondary text-xs py-2 px-3.5 shrink-0 disabled:opacity-50"
        >
          <Upload className="h-3.5 w-3.5 mr-1.5" />
          {isUploading ? 'Uploading...' : qrImage ? 'Change QR Image' : 'Upload QR Image'}
        </button>
      </div>

      {errorMessage && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/60 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-5 flex flex-col items-center">
          {qrImage ? (
            <div
              onClick={handleUpload}
              className="group relative bg-white p-3.5 rounded-xl border border-gray-200 dark:border-gray-600 shadow-sm cursor-pointer hover:border-blue-400 transition-colors"
              title="Click to replace QR image"
            >
              <img
                src={qrImage}
                alt="Payment QR Code"
                className="w-44 h-44 object-contain rounded-lg"
              />
            </div>
          ) : (
            <div
              onClick={handleUpload}
              className="w-full py-8 px-4 flex flex-col items-center justify-center border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl cursor-pointer hover:border-blue-400 dark:hover:border-blue-500 hover:bg-slate-50/80 dark:hover:bg-gray-900/40 transition-colors"
            >
              <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-2.5">
                <QrCode className="h-6 w-6" />
              </div>
              <p className="text-xs font-semibold text-gray-800 dark:text-gray-200">
                Click to upload UPI QR
              </p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                PNG or JPG (300×300px+)
              </p>
            </div>
          )}
        </div>

        <div className="md:col-span-7 space-y-3">
          <div className="bg-slate-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              How Storefront Payment Works
            </h4>
            <div className="space-y-2 text-xs text-gray-600 dark:text-gray-300">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Upload your GPay, PhonePe, Paytm, or merchant UPI QR image.</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Make sure the QR borders and modules are crisp and uncropped.</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Paid orders sync straight into your Desktop print queue.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QRUploader;
