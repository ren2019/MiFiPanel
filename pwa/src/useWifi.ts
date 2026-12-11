import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { draftPasswordKeys, isPassword, parseWifiStatus, passwordKey, updateDraft, validateWifiDraft, wifiBands, wifiChanges } from './wifi';
import type { Password, WifiDraft, WifiSettings, WifiSnapshot } from './wifi';

const readWifi = async (signal: AbortSignal) =>
  parseWifiStatus(await api.wifi(AbortSignal.any([signal, AbortSignal.timeout(4_000)])));
type WifiRead = Awaited<ReturnType<typeof readWifi>>;
const passwordKeys = wifiBands.map(passwordKey);

function passwordConflicts(draft: WifiDraft, baseline: WifiRead['passwords'], latest: WifiRead['passwords']) {
  return [...draftPasswordKeys(draft)].filter((key) => !baseline[key] || baseline[key] !== latest[key]);
}

const delay = (signal: AbortSignal, ms: number) => new Promise<void>((resolve) => {
  const finish = () => {
    clearTimeout(timer);
    signal.removeEventListener('abort', finish);
    resolve();
  };
  const timer = window.setTimeout(finish, ms);
  signal.addEventListener('abort', finish, { once: true });
});

type NoticeText = [chinese: string, english: string];
type Notice = { kind: 'working' | 'error' | 'success'; text: NoticeText };
export function useWifi(demo: boolean) {
  const [reading, setReading] = useState<{ snapshot: WifiSnapshot; time: number }>();
  const [draft, setDraft] = useState<WifiDraft>({});
  const [review, setReview] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [changedPasswords, setChangedPasswords] = useState<Password[]>([]);
  // Existing credentials stay off the rendered model and live only until this page/session closes.
  const latestPasswords = useRef<WifiRead['passwords']>({});
  const passwordBaseline = useRef<WifiRead['passwords']>({});
  const pending = useRef<WifiSettings | null>(null);
  const current = useRef<AbortController | null>(null);
  const observed = reading?.snapshot;

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    current.current = controller;
    void readWifi(controller.signal).then(({ snapshot, passwords }) => {
      if (controller.signal.aborted) return;
      latestPasswords.current = passwords;
      passwordBaseline.current = { ...passwords };
      setReading({ snapshot, time: Date.now() });
    }).catch(() => {
      if (!controller.signal.aborted) setNotice({ kind: 'error', text: ['读取 Wi-Fi 设置失败，请重新读取。', 'Could not read Wi-Fi settings. Read again to retry.'] });
    }).finally(() => {
      if (current.current === controller) current.current = null;
    });
    return () => {
      controller.abort();
      current.current?.abort();
      current.current = null;
      pending.current = null;
      latestPasswords.current = {};
      passwordBaseline.current = {};
    };
  }, [demo]);

  function readback(response: WifiRead) {
    setReading({ snapshot: response.snapshot, time: Date.now() });
    setStale(false);
    const settings = pending.current;
    const matched = !!settings && wifiChanges(draft).every(({ key }) =>
      (isPassword(key) ? response.passwords[key] : response.snapshot.configured[key]) === settings[key]);
    latestPasswords.current = response.passwords;
    const affected = draftPasswordKeys(matched ? {} : draft);
    for (const key of passwordKeys) {
      if (!affected.has(key)) passwordBaseline.current[key] = response.passwords[key];
    }
    setChangedPasswords(matched ? [] : passwordConflicts(draft, passwordBaseline.current, response.passwords));
    if (matched) {
      pending.current = null;
      setDraft({});
      setUncertain(false);
    }
    return matched;
  }

  async function refresh() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setReview(false);
    setNotice({ kind: 'working', text: ['正在读取热点设置…', 'Reading hotspot settings…'] });
    try {
      const response = await readWifi(controller.signal);
      controller.signal.throwIfAborted();
      const matched = readback(response);
      setNotice(matched ? { kind: 'success', text: ['已重新连接，设备配置与提交值一致。请查看实际信道和带宽。', 'Reconnected. The device settings match the submitted values. Check the actual channel and width.'] }
        : pending.current ? { kind: 'error', text: ['已重新连接，设备配置仍与提交值不一致。请核对最新读数和草稿。', 'Reconnected. The device settings still differ from the submitted values. Check the latest reading and your draft.'] } : undefined);
    } catch {
      if (!controller.signal.aborted) {
        setStale(true);
        setNotice({ kind: 'error', text: ['读取失败。请重新连接热点，或通过 USB／备用网络打开设备后台，再重新读取。', 'Could not read settings. Reconnect to the hotspot or open device management over USB or a backup network, then read again.'] });
      }
    } finally {
      if (current.current === controller) current.current = null;
    }
  }

  async function submit() {
    if (current.current || !review || !observed || stale || pending.current) return;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setNotice({ kind: 'working', text: ['正在核对当前设备配置…', 'Checking current device settings…'] });
    setReview(false);
    try {
      const latest = await readWifi(signal);
      signal.throwIfAborted();
      const credentialsChanged = passwordConflicts(draft, passwordBaseline.current, latest.passwords);
      readback(latest);
      const validation = validateWifiDraft(latest.snapshot, draft);
      const changed = wifiChanges(draft).some(({ key, entry }) => entry.before !== latest.snapshot.configured[key]);
      if (credentialsChanged.length || validation || changed) {
        const text: NoticeText = credentialsChanged.length ? ['设备密码已变化或无法核实。请核对来源和目标频段，再重新审阅草稿。', 'The device password changed or could not be verified. Check the source and target bands, then review the draft again.']
          : validation ? [validation, validateWifiDraft(latest.snapshot, draft, (_, en) => en)]
          : ['设备设置已变化。请核对最新读数后重新审阅草稿。', 'Device settings have changed. Check the latest reading, then review the draft again.'];
        setNotice({ kind: 'error', text });
        return;
      }
      const settings: WifiSettings = {};
      for (const { key, entry } of wifiChanges(draft)) {
        const value = entry.kind === 'value' ? entry.value : latest.passwords[passwordKey(entry.source)];
        if (value === undefined) {
          setNotice({ kind: 'error', text: ['设备未返回可复制的来源密码。请取消复制密码或输入新密码。', 'The device did not return a password to copy. Cancel the copy or enter a new password.'] });
          return;
        }
        settings[key] = value;
      }
      pending.current = settings;
      let accepted = false;
      setNotice({ kind: 'working', text: ['正在提交 Wi-Fi 设置，连接可能暂时中断…', 'Submitting Wi-Fi settings. The connection may briefly drop…'] });
      try {
        await api.wifiSet(settings, AbortSignal.any([signal, AbortSignal.timeout(10_000)]));
        accepted = true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 400) {
          pending.current = null;
          setStale(true);
          setNotice({ kind: 'error', text: ['设备拒绝了 Wi-Fi 设置。草稿已保留，请重新读取后检查固件选项。', 'The device rejected the Wi-Fi settings. Your draft was kept. Read again and check the firmware options.'] });
          return;
        }
      }
      setNotice({ kind: 'working', text: ['正在等待重新连接并回读设置…', 'Waiting to reconnect and read back the settings…'] });
      for (const pause of [1_000, 2_000, 4_000, 8_000]) {
        signal.throwIfAborted();
        await delay(signal, pause);
        signal.throwIfAborted();
        try {
          const response = await readWifi(signal);
          signal.throwIfAborted();
          if (readback(response)) {
            setNotice({ kind: 'success', text: accepted
              ? ['设备配置回读一致。请查看实际信道和带宽。', 'The device readback matches the submitted settings. Check the actual channel and width.']
              : ['提交响应中断，重新连接后设备配置与提交值一致。请查看实际信道和带宽。', 'The submission response was interrupted. After reconnecting, the device settings match the submitted values. Check the actual channel and width.'] });
            return;
          }
        } catch {
          // Wi-Fi may be reconnecting. Only repeat the read.
        }
      }
      signal.throwIfAborted();
      setStale(true);
      setUncertain(true);
      setNotice({ kind: 'error', text: ['尚未核实提交结果。请重新连接热点，或通过 USB／备用网络打开设备后台，再重新读取。', 'The outcome is unverified. Reconnect to the hotspot or open device management over USB or a backup network, then read again.'] });
    } catch {
      if (!signal.aborted) {
        setStale(true);
        setNotice({ kind: 'error', text: ['提交前读取失败。草稿已保留，请恢复连接后重新读取。', 'Could not read the settings before submission. Your draft was kept. Restore the connection and read again.'] });
      }
    } finally {
      if (current.current === controller) current.current = null;
    }
  }

  const changes = wifiChanges(draft);
  const affectedPasswords = draftPasswordKeys(draft);
  const credentialConflict = changedPasswords.some((key) => affectedPasswords.has(key));

  function resetPasswordBaseline() {
    passwordBaseline.current = { ...latestPasswords.current };
    setChangedPasswords([]);
  }

  function clearDraft() {
    resetPasswordBaseline();
    setDraft({});
    setNotice(undefined);
  }

  function rebase() {
    if (!observed || stale || current.current) return;
    const next: WifiDraft = {};
    for (const { key, entry } of changes) {
      if (observed.configured[key] === undefined) next[key] = entry;
      else Object.assign(next, updateDraft(next, observed, key, entry));
    }
    pending.current = null;
    resetPasswordBaseline();
    setChangedPasswords(passwordConflicts(next, passwordBaseline.current, latestPasswords.current));
    setUncertain(false);
    setDraft(next);
    setNotice(undefined);
  }

  return { reading, draft, setDraft, review, setReview, notice, stale, uncertain, changes, refresh, submit, rebase, clearDraft, credentialConflict };
}
