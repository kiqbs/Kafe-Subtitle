import { describe, expect, it } from 'vitest';
import { parseSrt } from '../../src/core/srt-parser.js';

describe('parseSrt', () => {
  it('parses standard multi-line SRT with comma or dot milliseconds', () => {
    const srt = `1
00:00:01,500 --> 00:00:04,000
Hello world!
Second line

2
00:00:05.250 --> 00:00:07.5
<i>Italic line</i>
`;
    const cues = parseSrt(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      startMs: 1500,
      endMs: 4000,
      text: 'Hello world!\nSecond line',
    });
    expect(cues[1]).toEqual({
      startMs: 5250,
      endMs: 7500,
      text: '<i>Italic line</i>',
    });
  });

  it('sanitizes legacy ASS positioning and font tags while keeping italics', () => {
    const srt = `1
00:00:01,000 --> 00:00:03,000
{\\an8}<font color="#ffff00"><i>Wait for me</i></font>
`;
    const cues = parseSrt(srt);
    expect(cues[0]?.text).toBe('<i>Wait for me</i>');
  });

  it('resolves internal self-overlaps and sorts out-of-order blocks', () => {
    const srt = `2
00:00:03,000 --> 00:00:06,000
Second cue

1
00:00:01,000 --> 00:00:04,000
First cue overlapping second
`;
    const cues = parseSrt(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toEqual({
      startMs: 1000,
      endMs: 3000,
      text: 'First cue overlapping second',
    });
    expect(cues[1]).toEqual({
      startMs: 3000,
      endMs: 6000,
      text: 'Second cue',
    });
  });
});
