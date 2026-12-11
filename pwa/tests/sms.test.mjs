import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSmsMessages, smsVerificationCode } from '../src/sms.ts';

const wms = (value) => Array.from({ length: value.length }, (_, index) =>
  value.charCodeAt(index).toString(16).padStart(4, '0')).join('');

test('OpenUI WMS records decode text and sender using their stored code units', () => {
  const messages = parseSmsMessages({ messages: [
    { id: '3', number: wms('服务台'), content: wms('您的验证码为 482193'), date: '2026-12-11', tag: '1' },
    { id: 2, number: wms('+8610086'), content: wms('通知 ✅'), tag: 0 },
    { id: 1, number: '10086', content: '482193' },
  ] });
  assert.deepEqual(messages.map(({ sender, content }) => [sender, content]), [
    ['服务台', '您的验证码为 482193'], ['+8610086', '通知 ✅'], ['10086', '482193'],
  ]);
  assert.equal(messages[0].tag, 1);
});

test('an empty list has a distinct contract from a malformed response', () => {
  assert.deepEqual(parseSmsMessages({ messages: [] }), []);
  assert.deepEqual(parseSmsMessages([]), []);
  assert.throws(() => parseSmsMessages({ message: '' }), /无法识别/);
});

test('WMS content can have an all-digit encoding without being a plain phone number', () => {
  const [message] = parseSmsMessages({ messages: [{ id: 1, number: '1234567890123456', content: '62115728590474067528623767657535' }] });
  assert.equal(message.sender, '1234567890123456');
  assert.equal(message.content, '我在处理用户来电');
});

test('verification code requires an adjacent cue instead of an unrelated earlier number', () => {
  assert.equal(smsVerificationCode('订单 123456，验证码为：482193，请勿泄露。'), '482193');
  assert.equal(smsVerificationCode('【305711】是您的验证码。'), '305711');
  assert.equal(smsVerificationCode('Your verification code is: 018397.'), '018397');
  assert.equal(smsVerificationCode('305711 is your verification code.'), '305711');
  assert.equal(smsVerificationCode('订单 123456，验证码已过期。'), undefined);
  assert.equal(smsVerificationCode('验证码为：1111222233'), undefined);
});
