# 녹화한 프레임에 확대(줌)를 입힌다. video/record-demo.mjs 가 녹화 뒤에 부른다.
#   사용법: python3 video/zoom-frames.py <zoom.json>   (Pillow 필요)
#   zoom.json = { viewport: {width, height}, ease: 초, events: [{at, rect|null}], frames: [{file, t}] }
#   events 는 영상 시각 at 에 rect(CSS px, null 이면 전체 화면)로 ease 초 동안 부드럽게 옮겨 가라는 뜻이다.
#   프레임 크기(예: 2560x1440)와 viewport(1280x720)의 비율로 CSS px 를 픽셀로 바꾸고,
#   소수점 영역을 그대로 잘라 키워 흔들림 없이 확대한다. 확대가 없는 프레임은 건드리지 않는다.
import json
import sys
from typing import Callable

from PIL import Image

Rect = tuple[float, float, float, float]

JPEG_QUALITY = 95
EPSILON = 0.01


def ease(k: float) -> float:
    return 2 * k * k if k < 0.5 else 1 - ((-2 * k + 2) ** 2) / 2


def lerp(a: Rect, b: Rect, k: float) -> Rect:
    return tuple(x + (y - x) * k for x, y in zip(a, b))


def build_timeline(spec: dict) -> tuple[Rect, Callable[[float], Rect]]:
    full = (0.0, 0.0, float(spec['viewport']['width']), float(spec['viewport']['height']))
    duration = float(spec['ease'])
    events = sorted(spec['events'], key=lambda event: event['at'])
    targets = []
    for event in events:
        rect = event['rect']
        targets.append(full if rect is None else (rect['x'], rect['y'], rect['width'], rect['height']))
    # 각 이벤트가 시작될 때의 실제 영역(앞 전환이 덜 끝났으면 그 중간값)
    starts = []
    for index, event in enumerate(events):
        if index == 0:
            starts.append(full)
            continue
        previous = events[index - 1]
        progress = min(1.0, (event['at'] - previous['at']) / duration)
        starts.append(lerp(starts[-1], targets[index - 1], ease(progress)))

    def rect_at(t: float) -> Rect:
        current = None
        for index, event in enumerate(events):
            if event['at'] <= t:
                current = index
            else:
                break
        if current is None:
            return full
        progress = min(1.0, (t - events[current]['at']) / duration)
        return lerp(starts[current], targets[current], ease(progress))

    return full, rect_at


def main(path: str) -> None:
    with open(path, encoding='utf8') as handle:
        spec = json.load(handle)
    full, rect_at = build_timeline(spec)
    viewport_width = spec['viewport']['width']
    changed = 0
    for frame in spec['frames']:
        rect = rect_at(frame['t'])
        if all(abs(a - b) < EPSILON for a, b in zip(rect, full)):
            continue
        with Image.open(frame['file']) as image:
            image.load()
            scale = image.width / viewport_width
            x, y, width, height = (value * scale for value in rect)
            zoomed = image.resize(image.size, Image.LANCZOS, box=(x, y, x + width, y + height))
        zoomed.save(frame['file'], quality=JPEG_QUALITY)
        changed += 1
    print(f'확대 적용: 프레임 {changed}/{len(spec["frames"])}개, 확대 구간 {sum(1 for e in spec["events"] if e["rect"])}곳')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print('사용법: python3 video/zoom-frames.py <zoom.json>', file=sys.stderr)
        sys.exit(1)
    main(sys.argv[1])
