'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, X, AlertCircle, ScanLine } from 'lucide-react';

type NativeBarcodeDetector = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type NativeBarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

const NATIVE_FORMATS = ['code_128', 'ean_13', 'ean_8', 'qr_code', 'upc_a', 'upc_e', 'code_39', 'itf'];

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function unlockScanAudio() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => undefined);
  }
}

function playScanBeep() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1850, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  } catch {
    // ignore unsupported audio
  }
}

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
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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
      setStatus('starting');
      return;
    }

    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finishWithCode = (raw: string) => {
      const code = raw.trim();
      if (!code || !active) return;
      active = false;
      if (timer) clearTimeout(timer);
      stop();
      playScanBeep();
      try {
        navigator.vibrate?.(60);
      } catch {
        // ignore unsupported vibration
      }
      onDetectedRef.current(code);
      onCloseRef.current();
    };

    const start = async () => {
      setError('');
      setStatus('starting');
      unlockScanAudio();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus('error');
        setError('Camera unavailable in this browser. Please enter the barcode below or use a USB/Bluetooth scanner.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        // Enable continuous autofocus where supported (helps sharp 1D barcodes on mobile).
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.applyConstraints === 'function') {
          const caps = (track.getCapabilities?.() ?? {}) as { focusMode?: string[] };
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined);
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        if (!active) return;

        // 1. Prefer native BarcodeDetector when available and supports Code 128.
        let nativeDetector: NativeBarcodeDetector | null = null;
        const DetectorCtor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }).BarcodeDetector;
        if (DetectorCtor) {
          try {
            let formats = NATIVE_FORMATS;
            if (typeof DetectorCtor.getSupportedFormats === 'function') {
              const supported = await DetectorCtor.getSupportedFormats();
              formats = NATIVE_FORMATS.filter((f) => supported.includes(f));
            }
            if (formats.includes('code_128')) {
              nativeDetector = new DetectorCtor({ formats });
            }
          } catch {
            nativeDetector = null;
          }
        }

        if (!active) return;

        if (nativeDetector) {
          setStatus('scanning');
          const tickNative = async () => {
            if (!active) return;
            const video = videoRef.current;
            if (video && video.readyState >= 2) {
              try {
                const codes = await nativeDetector!.detect(video);
                const hit = codes?.find((c) => c.rawValue)?.rawValue;
                if (hit) {
                  finishWithCode(hit);
                  return;
                }
              } catch {
                // ignore frame errors
              }
            }
            if (active) timer = setTimeout(tickNative, 180);
          };
          tickNative();
          return;
        }

        // 2. Cross-browser pure-JS fallback via @zxing/library (works on iOS Safari, iOS Chrome, Firefox, Desktop Safari).
        const zxing = await import('@zxing/library');
        if (!active) return;

        const hints = new Map<import('@zxing/library').DecodeHintType, unknown>();
        hints.set(zxing.DecodeHintType.POSSIBLE_FORMATS, [
          zxing.BarcodeFormat.CODE_128,
          zxing.BarcodeFormat.EAN_13,
          zxing.BarcodeFormat.EAN_8,
          zxing.BarcodeFormat.UPC_A,
          zxing.BarcodeFormat.UPC_E,
          zxing.BarcodeFormat.CODE_39,
          zxing.BarcodeFormat.ITF,
          zxing.BarcodeFormat.QR_CODE,
        ]);
        hints.set(zxing.DecodeHintType.TRY_HARDER, true);

        const reader = new zxing.MultiFormatReader();
        reader.setHints(hints);

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          setStatus('error');
          setError('Unable to initialize barcode decoder. Please enter the barcode below.');
          return;
        }

        const decodeRegion = (sx: number, sy: number, sw: number, sh: number): string | null => {
          const maxWidth = 960;
          const scale = sw > maxWidth ? maxWidth / sw : 1;
          const tw = Math.max(1, Math.round(sw * scale));
          const th = Math.max(1, Math.round(sh * scale));

          if (canvas.width !== tw || canvas.height !== th) {
            canvas.width = tw;
            canvas.height = th;
          }

          ctx.drawImage(videoRef.current!, sx, sy, sw, sh, 0, 0, tw, th);
          const imageData = ctx.getImageData(0, 0, tw, th);
          const data = imageData.data;
          const len = tw * th;
          const luminances = new Uint8ClampedArray(len);
          for (let i = 0; i < len; i++) {
            const o = i * 4;
            luminances[i] = (data[o] * 77 + data[o + 1] * 150 + data[o + 2] * 29) >> 8;
          }

          try {
            const source = new zxing.RGBLuminanceSource(luminances, tw, th);
            const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(source));
            const result = reader.decode(bitmap);
            return result?.getText() || null;
          } catch {
            return null;
          } finally {
            reader.reset();
          }
        };

        setStatus('scanning');
        let frameCount = 0;

        const tickZxing = () => {
          if (!active) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;

            // Prioritize the center horizontal band (matches viewfinder frame).
            const cropW = Math.round(vw * 0.88);
            const cropH = Math.round(vh * 0.45);
            const cropX = Math.round((vw - cropW) / 2);
            const cropY = Math.round((vh - cropH) / 2);

            let text = decodeRegion(cropX, cropY, cropW, cropH);

            // Every other frame, also try the full frame in case the barcode sits outside the box.
            if (!text && frameCount % 2 === 1) {
              text = decodeRegion(0, 0, vw, vh);
            }
            frameCount++;

            if (text) {
              finishWithCode(text);
              return;
            }
          }
          if (active) timer = setTimeout(tickZxing, 160);
        };

        tickZxing();
      } catch {
        if (!active) return;
        setStatus('error');
        setError('Camera unavailable. Please allow camera permission or enter barcode below.');
      }
    };

    start();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      stop();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm"
      onPointerDown={unlockScanAudio}
      onTouchStart={unlockScanAudio}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 overflow-hidden shadow-2xl text-white">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Camera className="w-4 h-4 text-emerald-400" /> Scan Article Barcode
          </div>
          <button
            type="button"
            onClick={() => { stop(); onClose(); }}
            aria-label="Close scanner"
          >
            <X className="w-4 h-4 text-slate-400 hover:text-white" />
          </button>
        </div>
        <div className="relative bg-black h-64 flex items-center justify-center">
          <video ref={videoRef} playsInline autoPlay muted className="w-full h-full object-cover" />
          <div className="pointer-events-none absolute inset-x-10 top-1/2 -translate-y-1/2 h-24 border-2 border-emerald-400/70 rounded-xl flex items-center justify-center">
            <ScanLine className="w-8 h-8 text-emerald-400/70 animate-pulse" />
          </div>
          {status === 'scanning' && !error && (
            <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-slate-950/75 border border-emerald-500/30 text-[10px] font-medium text-emerald-300">
              Hold barcode steady inside frame
            </div>
          )}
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
            autoComplete="off"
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
