'use strict';

const startup = new URLSearchParams(location.search);
const { t } = i18n;
i18n.setLanguage(startup.get('language'));
document.documentElement.dataset.theme = startup.get('theme') === 'light' ? 'light' : 'dark';

let staticText;
let appliedLanguage;
function localizeWindow(language) {
  const selected = language === 'en' ? 'en' : 'zh-CN';
  if (appliedLanguage === selected) return;
  if (!staticText) {
    staticText = [];
    const translatedText = /[\u3400-\u9fff]/;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (translatedText.test(text.data)) {
        const original = text.data;
        staticText.push(() => { text.data = original.replace(original.trim(), t(original.trim())); });
      }
    }
    for (const element of document.querySelectorAll('[title], [aria-label], [placeholder]')) {
      for (const attr of ['title', 'aria-label', 'placeholder']) {
        const original = element.getAttribute(attr);
        if (original && translatedText.test(original)) staticText.push(() => element.setAttribute(attr, t(original)));
      }
    }
  }
  i18n.setLanguage(selected);
  for (const translate of staticText) translate();
  document.documentElement.lang = selected;
  document.title = t('PICO 烧录工具');
  appliedLanguage = selected;
}
