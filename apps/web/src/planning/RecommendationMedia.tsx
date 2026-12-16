import { useEffect, useState } from 'react';
import { listingPhotoSchema } from '@fuzl/planning';
import type { ListingPhoto } from '@fuzl/planning';
import OutingArt from './OutingArt';

export default function RecommendationMedia({ kind, photo, name }: {
  kind: string; photo?: ListingPhoto; name?: string;
}) {
  const parsed = listingPhotoSchema.safeParse(photo);
  const valid = parsed.success ? parsed.data : undefined;
  return <Media key={valid ? valid.url + ':' + valid.entityId + ':' + valid.expiresAt : 'illustration'} kind={kind} photo={valid} name={name}/>;
}

function Media({kind, photo, name}: {kind: string; photo?: ListingPhoto; name?: string}) {
  const expiresAt = photo ? Date.parse(photo.expiresAt) : 0;
  const [visible, setVisible] = useState(() => expiresAt > Date.now());
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!photo || !visible) return;
    const timeout = window.setTimeout(() => setVisible(false), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [expiresAt, photo, visible]);
  return <figure className="recommendation-media"><div className="recommendation-image">
    <OutingArt kind={kind}/>
    {photo && visible && <img src={photo.url} alt={photo.kind === 'venue' ? `Photo of ${name ?? 'the listed venue'}` : `Promotional image for ${name ?? 'the listed event'}`}
      loading="lazy" decoding="async" referrerPolicy="no-referrer" data-loaded={loaded}
      onLoad={() => setLoaded(true)} onError={() => setVisible(false)}/>}
  </div>{photo&&<figcaption style={{visibility:visible&&loaded?'visible':'hidden'}}>{photo.kind==='venue'?'Venue photo':'Event image'} · {photo.attribution ?? 'Ticketmaster'}</figcaption>}</figure>;
}
