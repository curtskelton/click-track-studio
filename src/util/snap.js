// snap.js — Searching sorted lists of times: "which click is at or before 1:23.4?"
// and "which marker is nearest to where I dropped this hit?"
//
// New concept — binary search: on a sorted list we can find a value by repeatedly
// halving the search range, so even 100,000 clicks take only ~17 steps.

// Returns the index of the last item <= t, or -1 if every item is bigger.
export function lowerIndex(sorted, t) {
  let lo = 0;
  let hi = sorted.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= t) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

// The value in `sorted` closest to t (or t itself if the list is empty).
export function nearest(sorted, t) {
  if (!sorted.length) return t;
  const i = lowerIndex(sorted, t);
  if (i < 0) return sorted[0];
  if (i >= sorted.length - 1) return sorted[sorted.length - 1];
  return t - sorted[i] <= sorted[i + 1] - t ? sorted[i] : sorted[i + 1];
}
