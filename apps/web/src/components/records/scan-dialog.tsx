import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Not every browser has it, and TypeScript does not know it yet. */
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
const detectorIn = () => (globalThis as { BarcodeDetector?: new () => Detector }).BarcodeDetector;

/** Whether this browser can read barcodes and the device has a camera. */
export function useCanScan() {
  const [canScan, setCanScan] = useState(false);
  useEffect(() => {
    let isGone = false;
    if (!detectorIn() || !navigator.mediaDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        if (!isGone) setCanScan(devices.some(({ kind }) => kind === 'videoinput'));
      })
      .catch(() => {});
    return () => {
      isGone = true;
    };
  }, []);
  return canScan;
}

const PAUSE = 200;

interface ScanDialogProps {
  onScan: (code: string) => void;
  onClose: () => void;
}

/** Shows what the camera sees until there is a barcode in it. */
export function ScanDialog({ onScan, onClose }: ScanDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Scan a barcode</DialogTitle>
        </DialogHeader>
        <Camera
          onScan={(code) => {
            onScan(code);
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function Camera({ onScan }: Pick<ScanDialogProps, 'onScan'>) {
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(onScan);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    done.current = onScan;
  });

  useEffect(() => {
    let isGone = false;
    let stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    async function scan() {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const element = video.current;
      if (isGone || !element) return stop();
      element.srcObject = stream;
      await element.play();
      const detector = new (detectorIn()!)();
      while (!isGone) {
        const [found] = await detector.detect(element);
        if (isGone) return;
        if (found?.rawValue) return done.current(found.rawValue);
        await new Promise((resolve) => setTimeout(resolve, PAUSE));
      }
    }
    scan().catch((error: Error) => {
      stop();
      if (isGone) return;
      setProblem(
        error.name === 'NotAllowedError'
          ? 'Allow the camera in your browser, then try again.'
          : 'The camera does not work here. Type the code instead.',
      );
    });
    return () => {
      isGone = true;
      stop();
    };
  }, []);

  if (problem) {
    return (
      <p role="alert" className="text-destructive">
        {problem}
      </p>
    );
  }
  return (
    <>
      <video ref={video} muted playsInline className="aspect-video w-full rounded-lg bg-muted" />
      <p role="status" className="text-muted-foreground">
        Hold the barcode in front of the camera.
      </p>
    </>
  );
}
