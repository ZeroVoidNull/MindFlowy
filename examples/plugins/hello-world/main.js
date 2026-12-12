export default {
  async activate(ctx) {
    // 1. A command in the command palette
    ctx.commands.register('example.hello.greet', 'Hello World: Greet', async () => {
      const count = (await ctx.storage.get('greetCount', 0)) + 1;
      await ctx.storage.set('greetCount', count);
      ctx.ui.showToast(`Hello from a plugin! (greeted ${count} times)`);
    });

    // 2. A status bar item showing the number of selected topics
    ctx.ui.registerStatusBarItem({
      id: 'selection-count',
      text: () => `Selected: ${ctx.workbook.getSelectedTopicIds().length}`,
      tooltip: 'Hello World plugin'
    });

    // 3. A context menu item that appends "!" to a topic title (undoable)
    ctx.ui.registerContextMenuItem({
      id: 'exclaim',
      label: 'Add "!" to title',
      when: (topic) => !topic.title.endsWith('!'),
      onClick: (topic) => {
        ctx.workbook.mutate('Hello World: exclaim', (draft) => {
          const target = findTopic(draft, topic.id);
          if (target) target.title += '!';
        });
      }
    });

    // 4. A badge on topics that have more than 5 children
    ctx.renderer.registerNodeBadge((topic) => {
      const n = topic.children?.attached?.length ?? 0;
      return n > 5 ? { text: String(n), bgColor: '#6366f1', textColor: '#fff' } : null;
    });
  }
};

// Function declarations are hoisted, so helpers can live after `export default`.
function findTopic(workbook, id) {
  for (const sheet of workbook.sheets) {
    const found = walk(sheet.rootTopic);
    if (found) return found;
  }
  return null;

  function walk(t) {
    if (t.id === id) return t;
    for (const c of t.children?.attached ?? []) {
      const r = walk(c);
      if (r) return r;
    }
    return null;
  }
}
