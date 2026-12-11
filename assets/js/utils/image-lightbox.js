import { getPrivateMediaReadUrl } from './dom.js';

/** Abre una imagen privada en un diálogo modal y bloquea el documento de fondo. */
export function showLetterImageLightbox(sourceImage) {
  if (typeof document === 'undefined' || !document.body || !(sourceImage instanceof HTMLImageElement)) return false;
  const source = getPrivateMediaReadUrl(sourceImage.currentSrc || sourceImage.src || sourceImage.getAttribute('src') || '');
  if (!source) return false;
  const existing = document.querySelector('.letter-image-lightbox[open]');
  if (existing) return false;

  const dialog = document.createElement('dialog');
  dialog.className = 'letter-image-lightbox';
  dialog.setAttribute('aria-label', 'Imagen ampliada de la carta');
  dialog.setAttribute('aria-modal', 'true');

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'letter-image-lightbox-close';
  closeButton.setAttribute('aria-label', 'Cerrar imagen ampliada');
  const closeGlyph = document.createElement('span');
  closeGlyph.className = 'letter-image-lightbox-close-glyph';
  closeGlyph.setAttribute('aria-hidden', 'true');
  closeGlyph.textContent = '×';
  closeButton.append(closeGlyph);

  const image = document.createElement('img');
  image.src = source;
  image.alt = sourceImage.alt || 'Imagen de la carta ampliada';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';

  dialog.append(closeButton, image);
  document.body.append(dialog);

  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const scrollY = window.scrollY || window.pageYOffset || 0;
  const html = document.documentElement;
  const body = document.body;
  const ownsScrollLock = !html.classList.contains('modal-open');
  const previousHtmlOverflow = html.style.overflow;
  const previousBodyStyles = {
    position: body.style.position, top: body.style.top, left: body.style.left,
    right: body.style.right, width: body.style.width, overflow: body.style.overflow,
    overscrollBehavior: body.style.overscrollBehavior
  };
  if (ownsScrollLock) {
    html.classList.add('modal-open', 'letter-image-lightbox-open');
    html.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
  }

  let finalized = false;
  const finalize = () => {
    if (finalized) return;
    finalized = true;
    dialog.remove();
    if (ownsScrollLock) {
      html.classList.remove('modal-open', 'letter-image-lightbox-open');
      html.style.overflow = previousHtmlOverflow;
      body.style.position = previousBodyStyles.position;
      body.style.top = previousBodyStyles.top;
      body.style.left = previousBodyStyles.left;
      body.style.right = previousBodyStyles.right;
      body.style.width = previousBodyStyles.width;
      body.style.overflow = previousBodyStyles.overflow;
      body.style.overscrollBehavior = previousBodyStyles.overscrollBehavior;
      window.scrollTo({ left: 0, top: scrollY, behavior: 'instant' });
    }
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  };
  const close = () => {
    if (dialog.open && typeof dialog.close === 'function') {
      try { dialog.close(); } catch { dialog.removeAttribute('open'); }
    } else {
      dialog.removeAttribute('open');
    }
    finalize();
  };

  closeButton.addEventListener('click', close, { once: true });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  // Los gestos sobre el fondo del diálogo no deben desplazar la página en Safari/iOS.
  dialog.addEventListener('touchmove', event => {
    if (event.target === dialog) event.preventDefault();
  }, { passive: false });
  dialog.addEventListener('wheel', event => {
    if (event.target === dialog) event.preventDefault();
  }, { passive: false });
  dialog.addEventListener('close', finalize, { once: true });

  try {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  } catch {
    dialog.setAttribute('open', '');
  }
  closeButton.focus({ preventScroll: true });
  return true;
}
