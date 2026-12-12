import { t } from '../../i18n';
import { walkTopics } from '../../model/treeUtils';
import type { MindFlowyPlugin } from '../types';

export const statsWidgetPlugin: MindFlowyPlugin = {
  manifest: {
    id: 'mindflowy.stats-widget',
    name: t('plugins.stats.name'),
    version: '1.0.0',
    description: t('plugins.stats.desc'),
    author: 'MindFlowy',
    permissions: ['workbook:read', 'ui:mount'],
    isBuiltin: true
  },
  activate(ctx) {
    const computeStats = () => {
      const sheet = ctx.workbook.getActiveSheet();
      let topics = 0;
      let chars = 0;
      let maxDepth = 0;
      walkTopics(sheet.rootTopic, (tp, depth) => {
        topics += 1;
        chars += (tp.title || '').length + (tp.notes?.plain?.length || 0);
        if (depth + 1 > maxDepth) maxDepth = depth + 1;
      });
      return { topics, chars, maxDepth };
    };

    ctx.ui.registerStatusBarItem({
      id: 'stats-readout',
      text: () => {
        const s = computeStats();
        return t('plugins.stats.statusText', { chars: s.chars, depth: s.maxDepth });
      },
      tooltip: t('plugins.stats.tooltip'),
      onClick: () => {
        const s = computeStats();
        ctx.ui.showToast(
          t('plugins.stats.toastSummary', { topics: s.topics, chars: s.chars, depth: s.maxDepth })
        );
      }
    });

    ctx.commands.register('mindflowy.stats.summary', t('plugins.stats.commandTitle'), () => {
      const s = computeStats();
      ctx.ui.showToast(
        t('plugins.stats.toastSummary', { topics: s.topics, chars: s.chars, depth: s.maxDepth })
      );
    });
  }
};
