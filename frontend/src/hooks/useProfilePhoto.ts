import { useEffect, useState } from "react";
import { api } from "../services/api";

export function useProfilePhoto(token: string | null, key?: string) {
  const [photo, setPhoto] = useState<{ token: string; key: string; url: string } | null>(null);

  useEffect(() => {
    if (!token || !key) return;
    let active = true;
    let url: string | undefined;
    api.profilePhoto(token).then((blob) => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setPhoto({ token, key, url });
    }).catch(() => {
      if (active) setPhoto(null);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [token, key]);

  return photo?.token === token && photo?.key === key ? photo.url : null;
}
