function updateBizSlugPreview() {
  const slug = /** @type {HTMLInputElement|null} */ (document.getElementById('bizFormSlug'))?.value.trim();
  const preview = document.getElementById('bizSlugPreview');
  if (!preview) return;
  const base = (window.location.origin || 'https://app.praxura.de') + '/booking.html?u=';
  preview.textContent = slug ? base + slug : base + '<slug>';
}

/** @param {any} biz @param {any[]} standorte @param {(value: string) => string} escapeHtml */
export function openBusinessModal(biz, standorte, escapeHtml) {
  const modal = document.getElementById('businessModal');
  if (!modal) return;
  document.getElementById('businessModalTitle').textContent = biz ? 'Geschäft bearbeiten' : 'Neues Geschäft';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormId')).value = biz?.id || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormName')).value = biz?.business_name || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormStreet')).value = biz?.street || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormHouseNumber')).value = biz?.house_number || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormZip')).value = biz?.zip || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormCity')).value = biz?.city || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormPhone')).value = biz?.phone || '';
  /** @type {HTMLInputElement} */ (document.getElementById('bizFormSlug')).value = biz?.booking_slug || '';
  updateBizSlugPreview();

  const slugInp = /** @type {HTMLInputElement} */ (document.getElementById('bizFormSlug'));
  if (!slugInp.dataset.wired) {
    slugInp.dataset.wired = '1';
    slugInp.addEventListener('input', () => {
      // Normalize: lowercase + non-alphanum -> dash
      slugInp.value = slugInp.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
      updateBizSlugPreview();
    });
  }

  // "Diğer işletmemden kopyala" — sadece yeni business eklerken ve birden fazla varsa göster
  const copyWrap = document.getElementById('bizCopyServicesWrap');
  const copySel = document.getElementById('bizCopyServicesFrom');
  const aktive = standorte.filter(b => !b.archiviert_am);
  if (copyWrap && copySel) {
    if (!biz && aktive.length > 0) {
      copyWrap.hidden = false;
      copySel.innerHTML = '<option value="">— Nicht kopieren —</option>' +
        aktive.map(b => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.business_name)}</option>`).join('');
    } else {
      copyWrap.hidden = true;
    }
  }
  modal.hidden = false;
}
