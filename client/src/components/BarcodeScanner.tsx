import { useEffect, useRef, useState } from 'react';
import Quagga from '@ericblade/quagga2';
import Icon from './Icon';
import './BarcodeScanner.css';

interface Props {
  onDetected: (isbn: string) => void;
  onClose: () => void;
}

export default function BarcodeScanner({ onDetected, onClose }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const quaggaRef = useRef<typeof Quagga | null>(null);
  const lastCodeRef = useRef<string>('');
  const lastTimeRef = useRef<number>(0);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const [error, setError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [manualISBN, setManualISBN] = useState('');
  const [showManualEntry, setShowManualEntry] = useState(false);

  useEffect(() => {
    const online = () => setIsOnline(true);
    const offline = () => setIsOnline(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offline); };
  }, []);

  const stopCamera = () => {
    try { quaggaRef.current?.stop(); } catch (_) { /* already stopped */ }
    quaggaRef.current = null;
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  useEffect(() => {
    if (showManualEntry) return;
    let mounted = true;
    const container = containerRef.current;
    if (!container) return;

    if (!window.isSecureContext || !navigator.mediaDevices) {
      setError('The camera needs HTTPS.');
      return;
    }

    const handleError = (err: unknown) => {
      if (!mounted) return;
      const name = typeof err === 'object' && err !== null && 'name' in err ? String(err.name) : String(err);
      if (name.includes('NotAllowedError')) setError('Camera permission denied. Please allow camera access in your browser settings.');
      else if (name.includes('NotFoundError')) setError('No camera found.');
      else setError('Could not start the camera. Enter ISBN manually.');
      stopCamera();
    };

    const handleDetected = (result: { codeResult?: { code?: string | null } }) => {
      if (!mounted) return;
      const code = result?.codeResult?.code;
      if (!code || !/^97[89]\d{10}$/.test(code)) return;
      const now = Date.now();
      if (lastCodeRef.current === code && now - lastTimeRef.current < 3000) return;
      lastCodeRef.current = code;
      lastTimeRef.current = now;
      stopCamera();
      onDetectedRef.current(code);
    };

    container.innerHTML = '';
    const overlay = document.createElement('div');
    overlay.className = 'sc-overlay';
    overlay.innerHTML = '<div class="sc-frame"></div><div class="sc-line"></div>';
    container.appendChild(overlay);

    try {
      quaggaRef.current = Quagga;
      Quagga.init({
        inputStream: {
          type: 'LiveStream', target: container,
          constraints: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        },
        decoder: { readers: ['ean_reader'] },
        locate: true,
        locator: { patchSize: 'medium', halfSample: true },
      }, (err: unknown) => {
        if (!mounted) { try { Quagga.stop(); } catch (_) {} return; }
        if (err) { handleError(err); return; }
        try { Quagga.start(); } catch (startError) { handleError(startError); }
      });
      Quagga.onDetected(handleDetected);
    } catch (err) {
      handleError(err);
    }

    return () => {
      mounted = false;
      Quagga.offDetected(handleDetected);
      stopCamera();
    };
  }, [showManualEntry]);

  const submitISBN = () => { const cleaned = manualISBN.trim(); if (/^\d{10}(\d{3})?$|^\d{9}X$/.test(cleaned)) onDetected(cleaned); };

  return (
    <div className="sc">
      <header className="sc-header">
        <button type="button" className="sc-cancel" onClick={handleClose}>Cancel</button>
        <h2>Scan barcode</h2>
      </header>

      <div className="sc-body">
        {showManualEntry ? (
          <div className="sc-panel">
            <label className="sc-label" htmlFor="sc-isbn">Enter ISBN manually</label>
            <input
              id="sc-isbn"
              className="input-field"
              type="text"
              value={manualISBN}
              onChange={e => setManualISBN(e.target.value.replace(/[^\dXx]/g, '').toUpperCase())}
              onKeyDown={e => { if (e.key === 'Enter') submitISBN(); }}
              placeholder="Enter ISBN"
              maxLength={13}
              autoComplete="off"
              autoFocus
            />
            <button type="button" className="btn-primary" onClick={submitISBN}>Search</button>
            <button type="button" className="btn-quiet" onClick={() => { setError(null); setShowManualEntry(false); }}><Icon name="back" size={18} />Back</button>
          </div>
        ) : error ? (
          <div className="sc-panel">
            <span className="sc-mark"><Icon name="scan" size={40} /></span>
            <p className="sc-error" role="alert">{error}</p>
            <button type="button" className="btn-primary" onClick={() => setShowManualEntry(true)}>Enter ISBN manually</button>
            <button type="button" className="btn-quiet" onClick={handleClose}>Type the book instead</button>
          </div>
        ) : (
          <div className="sc-panel">
            {/* The key stops React reusing this div, and Quagga's video inside it, for the other views. */}
            <div key="camera" ref={containerRef} className="scanner-preview" />
            <p className="sc-hint">Point camera at book barcode (ISBN)</p>
            <button type="button" className="btn-quiet" onClick={() => { stopCamera(); setShowManualEntry(true); }}>Enter ISBN manually</button>
            {!isOnline && <p className="sc-hint"><Icon name="offline" size={16} /> ISBN lookup requires internet. Manual entry remains available.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
