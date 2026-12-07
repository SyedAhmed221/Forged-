import { it, expect } from 'vitest';
import {
  validateProbe,
  parseFfmpegFrameCount,
  parseFfmpegProgressPercent,
  unsupportedTwoChannelAudioFilters,
} from '../services/worker/src/media';
it('rejects non-video, zero duration, and incorrect containers', () => {
  for (const value of [
    {},
    {
      format: { format_name: 'mp4', duration: '0' },
      streams: [{ codec_type: 'video', width: 1920, height: 1080 }],
    },
    {
      format: { format_name: 'mp3', duration: '10' },
      streams: [{ codec_type: 'audio' }],
    },
    {
      format: { format_name: 'mov,mp4', duration: '10' },
      streams: [{ codec_type: 'audio' }],
    },
  ])
    expect(() => validateProbe(value)).toThrow();
});
it('records video and audio tracks from FFprobe', () => {
  expect(
    validateProbe({
      format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '12.5' },
      streams: [
        { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
        { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000' },
      ],
    }),
  ).toMatchObject({
    duration: 12.5,
    streams: [{ codec_type: 'video', width: 1920 }, { codec_type: 'audio' }],
  });
});

it('parses ffmpeg progress output into bounded percentages', () => {
  expect(parseFfmpegProgressPercent('out_time_us=89500000', 179)).toBe(50);
  expect(parseFfmpegProgressPercent('out_time_ms=179000000', 179)).toBe(99);
  expect(parseFfmpegProgressPercent('out_time_us=0', 179)).toBe(0);
  expect(parseFfmpegProgressPercent('frame=120', 179)).toBeUndefined();
  expect(parseFfmpegProgressPercent('out_time_us=1000000', 0)).toBeUndefined();
});

it('parses the final decoded frame count from ffmpeg progress output', () => {
  expect(
    parseFfmpegFrameCount(
      'frame=12\nprogress=continue\nframe= 1264\nprogress=end\n',
    ),
  ).toBe(1264);
  expect(parseFfmpegFrameCount('frame=0\nprogress=end\n')).toBeUndefined();
  expect(parseFfmpegFrameCount('')).toBeUndefined();
});

it('builds stereo channelmap filters for patched exotic 2-channel audio layouts', () => {
  const streams = [
    { codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920 },
    { codec_type: 'audio', codec_name: 'aac', channels: 1 },
  ];
  expect(
    unsupportedTwoChannelAudioFilters(
      "Input channel layout '2 channels (LFE+LFE2)' is not supported",
      streams,
    ),
  ).toEqual(['-filter:a:0', 'channelmap=map=0|1:channel_layout=stereo']);
  expect(
    unsupportedTwoChannelAudioFilters(
      "Input channel layout '2 channels (SL+SR)' is not supported",
      streams,
    ),
  ).toEqual(['-filter:a:0', 'channelmap=map=0|1:channel_layout=stereo']);
  expect(
    unsupportedTwoChannelAudioFilters('Invalid data found', streams),
  ).toEqual([]);
});
