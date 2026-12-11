import { Router } from 'lucide-react';
import { deviceAvatarCharacter, type ListedDevice } from '../profiles';

export function DeviceAvatar({ profile }: { profile?: Pick<ListedDevice, 'name' | 'avatar'> }) {
  const character = deviceAvatarCharacter(profile);
  return <span className="device-avatar" aria-hidden="true">{character ?? <Router size={19} />}</span>;
}
