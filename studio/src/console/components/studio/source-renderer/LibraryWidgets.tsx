import { useEffect, useRef, useState, type CSSProperties } from "react";
import { MdAnimation, MdMap } from "react-icons/md";

/**
 * The Library's components in Studio's preview, drawn as the website draws
 * them (upskale-backend's web runtime, widgets.tsx): a Lottie played by
 * lottie-web's light player (no expressions), a map from Google's Maps
 * JavaScript API with the project's display key. The app's are Flutter's
 * (dartLibrary.ts).
 */

const size = (value: unknown, fallback?: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallback;

export function PreviewLottie({
  src,
  loop = true,
  autoplay = true,
  fit,
  width,
  height,
  alt,
}: {
  src: unknown;
  loop?: boolean;
  autoplay?: boolean;
  fit?: string;
  width?: unknown;
  height?: unknown;
  alt?: unknown;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const address = typeof src === "string" && src.startsWith("https://") ? src : undefined;
  const aspect = fit === "cover" ? "xMidYMid slice" : fit === "fill" ? "none" : "xMidYMid meet";
  useEffect(() => {
    const element = box.current;
    if (!element || !address) return;
    let cancelled = false;
    let animation: { destroy(): void } | undefined;
    setFailed(false);
    import("lottie-web/build/player/lottie_light").then(
      ({ default: lottie }) => {
        if (cancelled) return;
        const played = lottie.loadAnimation({ container: element, renderer: "svg", loop, autoplay, path: address, rendererSettings: { preserveAspectRatio: aspect } });
        played.addEventListener("data_failed", () => setFailed(true));
        animation = played;
      },
      () => setFailed(true),
    );
    return () => {
      cancelled = true;
      animation?.destroy();
    };
  }, [address, loop, autoplay, aspect]);
  const label = typeof alt === "string" ? alt : "";
  const style: CSSProperties = { width: size(width) ?? "100%", height: size(height, 160) };
  if (!address || failed)
    return (
      <div className="source-library-note" style={style} role="note">
        <MdAnimation aria-hidden="true" />
        <span>{address ? "This animation didn't load." : "Lottie needs a web address starting https://."}</span>
      </div>
    );
  return <div ref={box} className="source-lottie" style={style} role={label ? "img" : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true} />;
}

let googleMapsLoading: { key: string; promise: Promise<any> } | undefined;

/** Google's Maps JavaScript API, loaded once (again only for another key). */
function googleMaps(key: string): Promise<any> {
  const w = window as any;
  if (googleMapsLoading?.key === key) return googleMapsLoading.promise;
  const promise = new Promise<void>((resolve, reject) => {
    w.__studioGoogleMaps = () => resolve();
    const script = document.createElement("script");
    script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) + "&loading=async&callback=__studioGoogleMaps";
    script.async = true;
    script.onerror = () => reject(new Error("Google Maps didn't load."));
    document.head.appendChild(script);
  })
    .then(() => Promise.all([w.google.maps.importLibrary("maps"), w.google.maps.importLibrary("marker")]))
    .then(() => w.google.maps)
    .catch((error) => {
      googleMapsLoading = undefined;
      throw error;
    });
  googleMapsLoading = { key, promise };
  return promise;
}

export interface PreviewMarker {
  latitude: number;
  longitude: number;
  id: string;
  title: string;
}

export function PreviewGoogleMap({
  apiKey,
  latitude,
  longitude,
  zoom = 14,
  mapType = "roadmap",
  height,
  interactive = true,
  markers,
  onMarkerTap,
}: {
  apiKey?: string;
  latitude: number;
  longitude: number;
  zoom?: number;
  mapType?: string;
  height?: unknown;
  interactive?: boolean;
  markers: PreviewMarker[];
  onMarkerTap?: (event: PreviewMarker) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const pins = useRef<any[]>([]);
  const info = useRef<any>(null);
  const tap = useRef(onMarkerTap);
  tap.current = onMarkerTap;
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  const tall = size(height, 240);
  useEffect(() => {
    if (!apiKey || !box.current) return;
    let cancelled = false;
    setFailed(false);
    googleMaps(apiKey).then(
      (maps) => {
        if (cancelled || !box.current) return;
        map.current = new maps.Map(box.current, { center: { lat: latitude, lng: longitude }, zoom, clickableIcons: false });
        info.current = new maps.InfoWindow();
        setReady((count) => count + 1);
      },
      () => setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // The map is made once per key; what changes after is set on it below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);
  useEffect(() => {
    map.current?.setOptions({
      center: { lat: latitude, lng: longitude },
      zoom,
      mapTypeId: mapType,
      gestureHandling: interactive ? "auto" : "none",
      disableDefaultUI: !interactive,
    });
  }, [ready, latitude, longitude, zoom, mapType, interactive]);
  const placed = JSON.stringify(markers);
  useEffect(() => {
    const target = map.current;
    if (!target) return;
    const maps = (window as any).google.maps;
    for (const pin of pins.current) pin.setMap(null);
    pins.current = markers.map((marker) => {
      const pin = new maps.Marker({ map: target, position: { lat: marker.latitude, lng: marker.longitude }, title: marker.title || undefined });
      pin.addListener("click", () => {
        if (marker.title) {
          // Text, never markup: a title can come from anyone's data.
          const label = document.createElement("span");
          label.textContent = marker.title;
          info.current?.setContent(label);
          info.current?.open({ map: target, anchor: pin });
        }
        tap.current?.(marker);
      });
      return pin;
    });
    // markers is read through placed: the same markers aren't placed again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, placed]);
  if (!apiKey || failed)
    return (
      <div className="source-library-note" style={{ height: tall }} role="note">
        <MdMap aria-hidden="true" />
        <span>
          {apiKey
            ? "Google Maps didn't load: check the key's restrictions allow this address."
            : "Add your Google Maps display key in Config → Maps to see the map. Without it, the app and website say the map is unavailable."}
        </span>
      </div>
    );
  return <div ref={box} className="source-google-map" style={{ height: tall }} />;
}
