// Optional authoring preferences; absent/unknown legacy fields are interpreted
// at render time only, without modifying saved URLs, captions or IDs.
export const IMAGE_FIT_OPTIONS = [
  { value: 'contain', label: 'Целиком, без обрезки' },
  { value: 'cover', label: 'Заполнить кадр (с обрезкой)' }
];
export const IMAGE_SIZE_OPTIONS = [
  { value: 'small', label: 'Компактно' },
  { value: 'medium', label: 'Стандартный' },
  { value: 'large', label: 'Крупно' }
];
export function imagePresentation(block) {
  return {
    fit: IMAGE_FIT_OPTIONS.some(item => item.value === block?.imageFit) ? block.imageFit : 'contain',
    size: IMAGE_SIZE_OPTIONS.some(item => item.value === block?.imageSize) ? block.imageSize : 'medium'
  };
}
