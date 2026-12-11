export interface SmsMessage {
  id: string;
  sender: string;
  content: string;
  date: string;
  tag: number;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeWms(value: unknown): string {
  const stored = text(value);
  if (!/^(?:[0-9a-f]{4}){2,}$/i.test(stored)) return stored;
  const asciiUnits = /^(?:00[2-7][0-9a-f]){2,}$/i.test(stored);
  if (!asciiUnits && /^\d{4,20}$/.test(stored)) return stored;
  const decoded = stored.replace(/[0-9a-f]{4}/gi, (word) => String.fromCharCode(Number.parseInt(word, 16)));
  return /[\u0000-\u0008\u000e-\u001f\u007f]|[\uD800-\uDFFF]/u.test(decoded) ? stored : decoded;
}

export class MalformedSmsList extends Error {}

export function parseSmsMessages(raw: unknown, unknownNumber = '未知号码'): SmsMessage[] {
  const values = Array.isArray(raw) ? raw : isRecord(raw) && Array.isArray(raw.messages) ? raw.messages : null;
  if (!values) throw new MalformedSmsList('设备返回了无法识别的短信列表');

  return values.flatMap((item) => {
    if (!isRecord(item) || text(item.id) === '') return [];
    return [{
      id: text(item.id), sender: decodeWms(item.number).trim() || unknownNumber,
      content: decodeWms(item.content), date: text(item.date), tag: Number(text(item.tag)),
    }];
  }).sort((a, b) => (Number(b.id) - Number(a.id)) || b.date.localeCompare(a.date));
}

const codeAfter = /(?:验证码|验证代码|取件码|verification code|one[- ]time code|passcode|\bOTP\b)(?:\s*(?:为|是|is))?[\s:：=【[(（]*([0-9]{4,8})(?![0-9])/i;
const codeBefore = /(?:^|\D)([0-9]{4,8})[\s】\])）]*(?:是(?:您的)?|is\s+your\s+)?(?:验证码|验证代码|取件码|verification code|one[- ]time code|passcode|\bOTP\b)/i;

export function smsVerificationCode(content: string): string | undefined {
  return codeAfter.exec(content)?.[1] ?? codeBefore.exec(content)?.[1];
}

export function listSmsThreads(messages: SmsMessage[], query: string, unknownNumber = '') {
  const search = query.trim().toLowerCase();
  const groups = new Map<string, SmsMessage[]>();
  for (const message of messages) {
    const group = groups.get(message.sender) ?? [];
    group.push(message);
    groups.set(message.sender, group);
  }
  return [...groups].flatMap(([sender, group]) => {
    const match = (sender || unknownNumber).toLowerCase().includes(search) ? group[0]
      : group.find(({ content }) => content.toLowerCase().includes(search));
    return match ? [{ sender, excerpt: match.content, unread: group.filter(({ tag }) => tag === 1).length }] : [];
  });
}
