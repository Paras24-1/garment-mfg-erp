'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, AlertCircle, ScanLine } from 'lucide-react';

export default function BarcodeScannerModal({
  isOpen,
  onDetected,
  onClose,
}: {
  isOpen: boolean;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState('');
  const [manualCode, setManualCode] = useState('');

  const stop = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stop();
      setError('');
      return;
    }

    let active = true;
    let timer: any = null;

    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        const Detector = (window as any).BarcodeDetector;
        if (Detector) {
          const detector = new Detector({ formats: ['code_128', 'ean_13', 'ean_8', 'qr_code', 'upc_a'] });
          timer = setInterval(async () => {
            if (!active || !videoRef.current || videoRef.current.readyState < 2) return;
            try {
              const codes = await detector.detect(videoRef.current);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                active = false;
                clearInterval(timer);
                stop();
                onDetected(codes[0].rawValue);
                onClose();
              }
            } catch {
              // ignore frame errors
            }
          }, 300);
        } else {
          setError('Live camera barcode auto-detect is not supported in this browser; enter barcode below or use a USB/Bluetooth barcode scanner.');
        }
      } catch {
        setError('Camera unavailable. Please allow camera permission or enter barcode below.');
      }
    };

    start();
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      stop();
    };
  }, [isOpen, onClose, onDetected]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden shadow-2xl text-white">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Camera className="w-4 h-4 text-emerald-400" /> Scan Article Barcode
          </div>
          <button onClick={() => { stop(); onClose(); }}><X className="w-4 h-4 text-slate-400 hover:text-white" /></button>
        </div>
        <div className="relative bg-black h-64 flex items-center justify-center">
          <video ref={videoRef} playsInline autoPlay muted className="w-full h-full object-cover" />
          <div className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 h-24 border-2 border-emerald-400/70 rounded-xl flex items-center justify-center">
            <ScanLine className="w-8 h-8 text-emerald-400/70 animate-pulse" />
          </div>
        </div>
        {error && (
          <div className="px-4 py-2.5 bg-amber-500/10 border-t border-amber-500/30 text-[11px] text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!manualCode.trim()) return;
            stop();
            onDetected(manualCode.trim());
            setManualCode('');
            onClose();
          }}
          className="p-4 flex gap-2 border-t border-slate-800"
        >
          <input
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Or type / scan barcode…"
            className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-mono outline-none"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold">
            Add
          </button>
        </form>
      </div>
    </div>
  );
}
