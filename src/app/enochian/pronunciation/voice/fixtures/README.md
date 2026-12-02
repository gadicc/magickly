# MP3 fixtures

Two silent MP3s of a quarter of a second, for `phrase.test.ts`'s tests of
`joinMp3` (plan 116, §5). CI has no ffmpeg, so they are committed rather
than made by the test. Each has what a voice's answer has around its
frames: an ID3v2.4 tag at the start, an Info (LAME) frame first, and an
ID3v1 tag at the end. Both are CBR, 44.1 kHz, mono; they differ only in
bitrate, so joining the two is refused.

Made once, on 2 December 2026, with ffmpeg 9.0.2 and LAME:

```bash
for b in 64 32; do
  ffmpeg -f lavfi -i anullsrc=r=44100:cl=mono -t 0.25 \
    -c:a libmp3lame -b:a ${b}k -id3v2_version 4 -write_id3v1 1 \
    -write_xing 1 -metadata title=silence \
    -fflags +bitexact -flags:a +bitexact silent-${b}k.mp3
done
```

| File | Bitrate | Bytes | SHA-256 |
| --- | --- | --- | --- |
| `silent-64k.mp3` | 64 kbps | 2,673 | `543808b9553dbce52607484fa7d8535bb7effc98ee02f011aa88247eaa3f1124` |
| `silent-32k.mp3` | 32 kbps | 1,498 | `ab113aabced0d2ed72f45900b49aa45d4bcc74df6b8931d3054c020e7c58e4b4` |

They hold silence and the title "silence", nothing else.
