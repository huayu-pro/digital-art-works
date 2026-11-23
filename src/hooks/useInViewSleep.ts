import { useEffect, useState, type RefObject } from 'react';

/**
 * 遵循 AGENTS.md 第 5 条性能铁律：
 * 利用 IntersectionObserver 检测不可见区域并触发休眠降耗，
 * 供当前动画层及后续 WebGL / Matter.js 引擎复用。
 */
export function useInViewSleep(
  ref: RefObject<HTMLElement | null>,
  rootMargin = '120px 0px',
): boolean {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsVisible(entry.isIntersecting);
        }
      },
      { rootMargin, threshold: 0.01 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, rootMargin]);

  return isVisible;
}
