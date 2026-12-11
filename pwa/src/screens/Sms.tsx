import { Button, Input } from '@magpie-ui/react';
import { ArrowLeft, Copy, MessageSquare, RotateCw, Search } from 'lucide-react';
import { useState } from 'react';
import { ApiError, localizeError } from '../api';
import { Card } from '../components';
import { useLocale, type Translate } from '../locale';
import { listSmsThreads, MalformedSmsList, smsVerificationCode, type SmsMessage } from '../sms';
import { PageHeader } from './PageParts';
import { useSmsList } from './useSmsList';

const demoMessages = {
  'zh-CN': [
    { id: '2', sender: '10000', content: '演示短信：您的验证码为 482193，请在 5 分钟内使用。', date: '演示数据', tag: 1 },
    { id: '1', sender: '10000', content: '演示短信：您可以在这里浏览设备 SIM 卡的历史消息。', date: '演示数据', tag: 0 },
  ],
  en: [
    { id: '2', sender: '10000', content: 'Sample SMS: Your verification code is 482193. Use it within 5 minutes.', date: 'Sample data', tag: 1 },
    { id: '1', sender: '10000', content: 'Sample SMS: You can browse messages stored on the device SIM here.', date: 'Sample data', tag: 0 },
  ],
} satisfies Record<string, SmsMessage[]>;

function SmsThread({ sender, messages, onBack }: { sender: string; messages: SmsMessage[]; onBack: () => void }) {
  const { t } = useLocale();
  const [copied, setCopied] = useState<'success' | 'unavailable'>();
  return (
    <div className="screen">
      <button className="back-link local-back" type="button" onClick={onBack}>
        <ArrowLeft size={14} aria-hidden="true" /> {t('返回短信', 'Back to messages')}
      </button>
      <PageHeader title={sender || t('未知号码', 'Unknown number')} />
      <div className="sms-thread">
        {[...messages].reverse().map((message) => {
          const outgoing = message.tag === 2 || message.tag === 3;
          const code = outgoing ? undefined : smsVerificationCode(message.content);
          return (
            <article className={`sms-bubble${outgoing ? ' outgoing' : ''}`} key={message.id}>
              {code && <div className="sms-code">
                <div><span className="muted small">{t('识别到的验证码', 'Detected verification code')}</span><strong>{code}</strong></div>
                <Button className="subtle-button" variant="outline" type="button" aria-label={t('复制验证码', 'Copy verification code')} onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(code);
                    setCopied('success');
                  } catch {
                    setCopied('unavailable');
                  }
                }}><Copy size={15} aria-hidden="true" /> {t('复制', 'Copy')}</Button>
              </div>}
              <p>{message.content}</p>
              {message.date && <time className="muted small">{message.date}</time>}
            </article>
          );
        })}
      </div>
      {copied && <span className="small muted" role="status">{copied === 'success' ? t('验证码已复制', 'Verification code copied')
        : t('复制不可用，可选中验证码手动复制', 'Clipboard unavailable. Select the code to copy it manually.')}</span>}
    </div>
  );
}

function SmsThreads({ messages, query, onSelect }: { messages: SmsMessage[]; query: string; onSelect: (sender: string) => void }) {
  const { t } = useLocale();
  const unknownNumber = t('未知号码', 'Unknown number');
  const threads = listSmsThreads(messages, query, unknownNumber);
  if (!threads.length) return <Card className="empty-state"><MessageSquare size={21} aria-hidden="true" />
    <strong>{query.trim() ? t('没有匹配的短信', 'No matching messages') : t('暂无短信', 'No messages')}</strong>
  </Card>;
  return <Card className="list-card">
    {threads.map(({ sender, excerpt, unread }) => (
      <button className="list-row" type="button" key={sender} onClick={() => onSelect(sender)}>
        <MessageSquare size={19} aria-hidden="true" />
        <div><strong>{sender || unknownNumber}</strong><span className="muted small sms-excerpt">{excerpt}</span></div>
        {unread > 0 && <span className="chip">{t(`${unread} 未读`, `${unread} unread`)}</span>}
      </button>
    ))}
  </Card>;
}

function smsReadError(error: unknown, t: Translate) {
  if (error instanceof ApiError && error.status === 503) {
    return t('设备短信服务暂不可用，稍后可重试', 'The device messaging service is temporarily unavailable. Try again later.');
  }
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return t('短信读取超时', 'Reading messages timed out.');
  }
  if (error instanceof MalformedSmsList) {
    return t('设备返回了无法识别的短信列表', 'The device returned an unrecognized message list.');
  }
  return localizeError(error, t, t('短信读取失败', 'Could not read device messages.'));
}

export function Sms({ demo }: { demo: boolean }) {
  const { locale, t } = useLocale();
  const searchLabel = t('搜索号码或短信', 'Search numbers or messages');
  const [sender, setSender] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const { result, reload } = useSmsList(!demo);
  const messages = demo ? demoMessages[locale] : result.kind === 'ready' ? result.messages : null;

  if (sender != null) {
    return <SmsThread sender={sender} messages={messages?.filter((item) => item.sender === sender) ?? []} onBack={() => setSender(null)} />;
  }

  return (
    <div className="screen">
      <PageHeader title={t('设备 SIM 短信', 'Device SIM messages')} />
      <div className="sms-tools">
        <label className="search-field">
          <Search size={17} aria-hidden="true" />
          <Input aria-label={searchLabel} placeholder={searchLabel} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {!demo && <Button className="icon-button" variant="outline" type="button" aria-label={t('刷新短信', 'Refresh messages')} onClick={reload} disabled={result.kind === 'loading'}>
          <RotateCw size={18} aria-hidden="true" />
        </Button>}
      </div>
      {demo && <p className="hint-box">{t('正在浏览示例短信。', 'You are viewing sample messages.')}</p>}
      {messages?.length === 500 && <p className="muted small">{t('显示最近 500 条短信，搜索仅覆盖当前列表。', 'Showing the latest 500 messages. Search covers this list.')}</p>}
      {!demo && result.kind === 'loading' && <p className="hint-box" role="status">{t('正在读取设备短信…', 'Reading device messages…')}</p>}
      {!demo && result.kind === 'error' && <p className="hint-box error" role="alert">{smsReadError(result.error, t)}</p>}
      {messages && <SmsThreads messages={messages} query={query} onSelect={setSender} />}
    </div>
  );
}
