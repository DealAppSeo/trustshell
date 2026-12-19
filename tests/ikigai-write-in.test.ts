import { echo, paidPath, snagOf, stepFor, strength, tinyHabit, type Answers } from '../lib/ikigai-path';
import { ask } from '../lib/onboarding-talk';
import { EMPTY_TALK } from '../lib/pai-profile';

const skipped: Answers = { talk: { ...EMPTY_TALK }, paid: '', snag: '', show: '', anchor: '' };
const written: Answers = {
  ...skipped, talk: { ...EMPTY_TALK, gives: 'fixing bikes', asked: 'flat tyres', who: 'students' },
  own: { paid: 'twice, in coffee', snag: 'my kids interrupt', show: 'short drawings', anchor: 'I feed the dog' },
};

describe('write-in answers', () => {
  it('quotes their words in what comes after', () => {
    expect(echo('who', written)).toContain('"twice, in coffee"');
    expect(echo('show', written)).toContain('"my kids interrupt"');
    expect(echo('anchor', written)).toContain('"short drawings"');
    expect(tinyHabit(written)).toContain('"I feed the dog"');
    expect(snagOf(written)?.text).toContain('"my kids interrupt"');
    expect(strength(written)?.evidence).toContain('"twice, in coffee"');
    expect(paidPath(written).steps.join(' ')).toContain('"short drawings"');
  });
  it('never puts a choice label into a later question, and is neutral after a skip', () => {
    expect(stepFor('show', { ...skipped, snag: 'seen' }).text).toBe('Which of these feels fine?');
    expect(tinyHabit(skipped)).not.toContain('morning drink');
    expect(ask('role', { v: 1, job: 'Something else' }).text).not.toContain('Something else');
    expect(ask('tools', { v: 1, role: 'engineer' }).text).not.toContain('engineer');
    expect(ask('tools', { v: 1, role: 'other', roleWords: 'beekeeper' }).text).toContain('"beekeeper"');
  });
});
