// One AI signature across static and generated interfaces.
const makeAIBadge = () => {
  const badge = document.createElement('span');
  badge.className = 'ai-badge';
  badge.textContent = 'AI';
  badge.title = '智能交互演示：当前使用规则和模拟数据';
  badge.setAttribute('aria-label', 'AI 智能交互演示');
  return badge;
};
function decorateIntelligentFeatures() {
  const result = document.querySelector('#assistantResult .intent');
  if (result && !result.querySelector('.ai-badge')) result.prepend(makeAIBadge());
  const heading = document.querySelector('#repairFlow h2');
  if (heading && !heading.closest('.success-state') && !heading.querySelector('.ai-badge')) heading.append(makeAIBadge());
  const parseButton = document.getElementById('parseRepair');
  if (parseButton && !parseButton.querySelector('.ai-badge')) {
    const badge = makeAIBadge(); badge.classList.add('on-accent'); parseButton.prepend(badge);
  }
  document.querySelectorAll('#repairFlow .boundary-tip, #modalContent .boundary-tip').forEach(tip => {
    // Only badges for AI explanations; workflow notes stay unlabelled.
    if (/系统判断|AI只|AI 只/.test(tip.textContent) && !tip.querySelector('.ai-badge')) {
      tip.querySelector('svg')?.remove(); tip.prepend(makeAIBadge());
    }
  });
  const note = document.getElementById('adminNote');
  if (note && !note.querySelector('.ai-badge')) note.prepend(makeAIBadge());
  document.querySelectorAll('.rec-label').forEach(label => {
    if (!label.querySelector('.ai-badge')) label.prepend(makeAIBadge());
  });
  // Academic risk is calculated by deterministic rules, not AI.
  const riskIcon = document.querySelector('.insight svg');
  if (riskIcon && riskIcon.dataset.kind !== 'rule') {
    const wrapper = document.createElement('span'); wrapper.innerHTML = svg('alert');
    const replacement = wrapper.firstElementChild; replacement.dataset.kind = 'rule'; riskIcon.replaceWith(replacement);
  }
}
decorateIntelligentFeatures();
const uiObserver = new MutationObserver(decorateIntelligentFeatures);
['assistantResult','repairFlow','adminNote','documentGrid','modalContent'].forEach(id => {
  uiObserver.observe(document.getElementById(id), {childList:true,subtree:true});
});
