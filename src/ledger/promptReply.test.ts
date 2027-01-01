import test from 'node:test';
import assert from 'node:assert/strict';
import { isCancelCommand, isConfirmCommand, resolveTypedQuestionReply } from './promptReply.ts';

test('resolveTypedQuestionReply matches option indices 1..N', () => {
  const opts = ['Cash (CASH)', 'UCO Bank (UCO)', 'Axis Bank (AXIS)'];
  assert.deepEqual(resolveTypedQuestionReply('1', opts), { kind: 'option', option: 'Cash (CASH)', index: 0 });
  assert.deepEqual(resolveTypedQuestionReply('2.', opts), { kind: 'option', option: 'UCO Bank (UCO)', index: 1 });
  assert.deepEqual(resolveTypedQuestionReply('option 3', opts), { kind: 'option', option: 'Axis Bank (AXIS)', index: 2 });
});

test('resolveTypedQuestionReply matches shorthand and Hinglish keywords', () => {
  const accountOpts = ['Cash (CASH)', 'UCO Bank (UCO)', 'Axis Bank (AXIS)'];
  assert.deepEqual(resolveTypedQuestionReply('uco', accountOpts), { kind: 'option', option: 'UCO Bank (UCO)', index: 1 });
  assert.deepEqual(resolveTypedQuestionReply('nakad', accountOpts), { kind: 'option', option: 'Cash (CASH)', index: 0 });

  const modeOpts = [
    'Received from Billu (R)',
    'Given to Billu (G)',
    'Paid to Billu (P)',
    'Interest received from Billu (I)',
  ];
  assert.deepEqual(resolveTypedQuestionReply('interest', modeOpts), {
    kind: 'option',
    option: 'Interest received from Billu (I)',
    index: 3,
  });
  assert.deepEqual(resolveTypedQuestionReply('byaj', modeOpts), {
    kind: 'option',
    option: 'Interest received from Billu (I)',
    index: 3,
  });
  assert.deepEqual(resolveTypedQuestionReply('R', modeOpts), {
    kind: 'option',
    option: 'Received from Billu (R)',
    index: 0,
  });
});

test('resolveTypedQuestionReply detects cancel, confirm, recommended, and new prompts', () => {
  const opts = ['Cash (CASH)', 'UCO Bank (UCO)'];
  assert.deepEqual(resolveTypedQuestionReply('cancel', opts), { kind: 'cancel' });
  assert.deepEqual(resolveTypedQuestionReply('yes', opts), { kind: 'option', option: 'Cash (CASH)', index: 0 });
  assert.deepEqual(resolveTypedQuestionReply('Fuel 500 cash', opts), { kind: 'new_prompt', text: 'Fuel 500 cash' });
  assert.equal(isConfirmCommand('post'), true);
  assert.equal(isConfirmCommand('haan'), true);
  assert.equal(isCancelCommand('nahi'), true);
});
