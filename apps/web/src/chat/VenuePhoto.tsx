import { useState } from 'react';
import type { ChatVenueResults,VenuePhoto as Photo } from '@fuzl/planning';
import Icon from '../ui/Icon';
const licenses = {
  'CC BY 2.0':'https://creativecommons.org/licenses/by/2.0/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/',
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};
export function PhotoEvidence({photo}:{photo?:Photo}){
  if(!photo)return null;
  return <div className="chat-photo-evidence">
    {photo.creditLine&&<p>{photo.creditLine}</p>}
    {photo.thumbnail&&<p>Displayed as a resized thumbnail; no crop or content edits by Fuzl.</p>}
    {photo.match&&<p>Photo matched to {photo.match.venue.name} · {photo.match.venue.address}. {photo.match.method==='reviewed-registry'?'Reviewed venue registry.':<><a href={`https://www.openstreetmap.org/${{n:'node',w:'way',r:'relation'}[photo.match.identity!.type]}/${photo.match.identity!.id}`} target="_blank" rel="noreferrer">Mapped venue</a> · <a href={`https://www.wikidata.org/wiki/${photo.match.identity!.wikidata}`} target="_blank" rel="noreferrer">Wikidata identity</a> · {photo.match.depictsChecked?'Commons depicts this item.':'Wikidata links this photograph to the venue.'}</>}</p>}
  </div>;
}
export default function VenuePhoto({item}:{item:ChatVenueResults['options'][number]}){
  const [loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false);
  const photo=item.photo,fixture=item.candidate.source==='demo';
  // Development-only diagnostic artwork never represents a recommended venue
  // and never requests the reserved fixture marker from an external server.
  const layout=typeof import.meta.env!=='undefined'&&import.meta.env.DEV&&fixture&&photo?.credit==='Synthetic layout fixture';
  const portrait=photo?.width===267;
  const diagnostic=layout?'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${portrait?267:640}" height="400"><rect width="100%" height="100%" fill="${portrait?'#274b4c':'#59402c'}"/><path d="M0 250 L130 120 L267 250 L420 150 L640 300 V400 H0Z" fill="#bd925d"/><text x="20" y="45" font-size="17" fill="white">${portrait?'PORTRAIT':'LANDSCAPE'} LAYOUT ONLY</text><text x="20" y="70" font-size="13" fill="white">Not a venue photograph</text></svg>`):undefined;

  return <figure className="chat-venue-photo">
    <div className="chat-venue-image" data-has-photo={Boolean(photo)} data-unavailable={!photo||failed} aria-busy={!!photo&&!loaded&&!failed}>
      {(!loaded||failed)&&<span role="status"><Icon name="image"/> {photo&&!failed?'Loading venue photo…':'Photo unavailable'}</span>}
      {photo&&!failed&&<img src={diagnostic??photo.thumbnail??photo.image} width={photo.width} height={photo.height}
        alt={fixture?'Synthetic photo layout fixture, not venue evidence':`Photograph of ${item.candidate.name} · ${item.candidate.address??'listed venue'}`}
        loading="lazy" decoding="async" referrerPolicy="no-referrer" data-loaded={loaded} onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>}
    </div>
    <figcaption>{photo&&<><a href={photo.source} target="_blank" rel="noreferrer" aria-label={`Photo source and attribution: ${photo.credit}`}>{photo.credit}</a> · <a href={licenses[photo.license]} target="_blank" rel="noreferrer">{photo.license}</a></>}</figcaption>
  </figure>;
}
