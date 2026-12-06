import React from 'react';
import { Download, Pause } from 'lucide-react';

interface DownloadIndicatorProps {
    status: 'idle' | 'downloading' | 'paused' | 'completed' | 'error';
    progress: number;
    onClick: (e: React.MouseEvent) => void;
}

const DownloadIndicator: React.FC<DownloadIndicatorProps> = ({ status, progress, onClick }) => {
    const size = 30;
    const strokeWidth = 2.75;
    const radius = (size - strokeWidth) / 2;
    const circumference = radius * 2 * Math.PI;
    const clampedProgress = Math.max(0, Math.min(100, progress || 0));

    const getStatusColor = () => {
        switch (status) {
            case 'downloading': return 'text-blue-600 dark:text-blue-400';
            case 'paused': return 'text-amber-500';
            case 'completed': return 'text-green-600 dark:text-green-400';
            case 'error': return 'text-red-500';
            default: return 'text-gray-400';
        }
    };

    const getIcon = () => {
        switch (status) {
            case 'downloading':
                return <Download className="w-3.5 h-3.5 animate-pulse" />;
            case 'paused':
                return <Pause className="w-3.5 h-3.5" />;
            case 'completed':
                return <Download className="w-3.5 h-3.5" />;
            default:
                return <Download className="w-3.5 h-3.5" />;
        }
    };

    // Show circle ONLY for downloading and paused states
    const showCircle = status === 'downloading' || status === 'paused';
    const circleProgress = status === 'completed' ? 100 : Math.max(5, clampedProgress);
    const circleOffset = circumference - (circleProgress / 100) * circumference;

    return (
        <button
            onClick={onClick}
            className={`relative flex items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors ${getStatusColor()}`}
            style={{ width: size, height: size }}
            title={status === 'completed' ? 'Downloaded ✓' : status === 'downloading' ? `Downloading ${Math.round(clampedProgress)}%` : 'Click to manage downloads'}
        >
            {showCircle && (
                <svg
                    className="absolute -rotate-90"
                    width={size}
                    height={size}
                    viewBox={`0 0 ${size} ${size}`}
                    style={{ left: 0, top: 0 }}
                >
                    {/* Background circle */}
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={strokeWidth}
                        opacity={0.22}
                    />
                    {/* Progress circle */}
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={strokeWidth}
                        strokeDasharray={circumference}
                        strokeDashoffset={circleOffset}
                        strokeLinecap="round"
                        className="transition-all duration-300"
                    />
                </svg>
            )}
            <div className="relative z-10">
                {getIcon()}
            </div>
        </button>
    );
};

export default DownloadIndicator;
