import { useEffect, useState } from "react";
import { playableBlob } from "../lib/mediaUrl";
import { useAppSelector } from "./redux";

/** Loads a private photo, video or audio file with the sign-in token and returns a local URL. */
export function useAuthMediaUrl(downloadPath: string | null | undefined) {
  const token = useAppSelector((s) => s.auth.access);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!downloadPath || !token) {
      setUrl(null);
      return;
    }
    let stopped = false;
    let objectUrl: string | null = null;
    setLoading(true);
    fetch(downloadPath, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        if (!r.ok) throw new Error("load failed");
        return r.blob();
      })
      .then((blob) => {
        if (stopped) return;
        objectUrl = URL.createObjectURL(playableBlob(blob));
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!stopped) setFailed(true);
      })
      .finally(() => {
        if (!stopped) setLoading(false);
      });
    return () => {
      stopped = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [downloadPath, token]);

  return { url, loading, failed };
}
