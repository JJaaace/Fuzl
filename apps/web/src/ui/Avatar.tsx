import { useState } from 'react';
import type { ChatClient } from '../chat/client';
import { ChatAsset } from '../chat/ChatImages';
import { personAccent } from '../planning/peoplePresentation';
import Icon from './Icon';

export default function Avatar({ id, name, client, path, image, className = '', version }: {
  id?: string | null; name?: string | null; client?: ChatClient; path?: string; image?: string;
  className?: string; version?: string;
}) {
  const initial = Array.from(name?.trim() ?? '')[0]?.toUpperCase();
  return <span className={`chat-avatar ${className}`} aria-hidden="true" style={id ? { background: personAccent(id) } : undefined}>
    {initial || <Icon name="user"/>}
    {client && path && <ChatAsset key={version ?? path} client={client} path={path}/>}
    {image && <AvatarImage key={image} image={image}/>}
  </span>;
}

function AvatarImage({ image }: { image: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <img src={image} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)}/>;
}
