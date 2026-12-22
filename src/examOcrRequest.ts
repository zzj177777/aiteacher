export async function requestExamOcr(image: Blob, engine: string, signal: AbortSignal) {
  const response = await fetch(`/api/exam-ocr?engine=${encodeURIComponent(engine)}`, {
    method: 'POST',
    headers: {'Content-Type': image.type},
    body: image,
    signal,
  });
  const data = await response.json();
  if (!response.ok || typeof data?.text !== 'string') {
    throw new Error(typeof data?.detail === 'string' ? data.detail : '未能识别这张图片，请重试。');
  }
  return {text: data.text as string, warning: typeof data.warning === 'string' ? data.warning : undefined};
}

export function examOcrError(failure: unknown) {
  if (failure instanceof TypeError) return '无法连接识别服务，请重试。';
  return failure instanceof Error ? failure.message : '识别失败，请重试。';
}
