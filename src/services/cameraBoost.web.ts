/**
 * The web camera (expo-camera on web) opens getUserMedia without a resolution,
 * which on iPhones usually means 640×480: barcodes then have to be held very
 * close, where the lens struggles to focus. Once the stream is running, ask the
 * track for Full HD, continuous autofocus and a slight zoom (so the phone can
 * be held further away, within focus range). Every constraint is optional —
 * a browser that does not support one just ignores it.
 */
import { useEffect } from 'react';

type Caps = MediaTrackCapabilities & { focusMode?: string[]; zoom?: { min: number; max: number } };

async function boost(track: MediaStreamTrack) {
  const caps = (track.getCapabilities?.() ?? {}) as Caps;
  const advanced: Record<string, unknown> = {};
  if (caps.focusMode?.includes('continuous')) advanced.focusMode = 'continuous';
  if (caps.zoom && caps.zoom.max >= 1.5) advanced.zoom = Math.max(caps.zoom.min, 1.5);
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  try {
    await track.applyConstraints({ ...size, ...(Object.keys(advanced).length ? { advanced: [advanced as MediaTrackConstraintSet] } : {}) });
  } catch {
    try {
      await track.applyConstraints(size);
    } catch {
      // keep the default stream
    }
  }
}

export function useCameraBoost(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const done = new Set<string>();
    const tick = () => {
      document.querySelectorAll('video').forEach((v) => {
        const stream = v.srcObject as MediaStream | null;
        stream?.getVideoTracks?.().forEach((track) => {
          if (done.has(track.id) || track.readyState !== 'live') return;
          done.add(track.id);
          boost(track);
        });
      });
    };
    tick();
    const id = setInterval(tick, 400);
    return () => clearInterval(id);
  }, [active]);
}
