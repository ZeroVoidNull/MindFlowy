import { nanoid } from 'nanoid';
import type { Sheet, StructureType, Topic, Workbook } from './types';

export function makeId(prefix = 'id'): string {
  return `${prefix}-${nanoid(8)}`;
}

export function createTopic(title: string, partial?: Partial<Topic>): Topic {
  return {
    id: makeId('t'),
    title,
    children: { attached: [] },
    ...partial
  };
}

export function createDefaultSheet(title = '中心画布', structure: StructureType = 'mind-map', themeId = 'sky-minimal'): Sheet {
  return {
    id: makeId('sheet'),
    title,
    themeId,
    rainbowBranches: true,
    taperedLines: true,
    relationships: [],
    rootTopic: createTopic('中心主题', {
      structure,
      children: {
        attached: [
          createTopic('分支主题 1'),
          createTopic('分支主题 2'),
          createTopic('分支主题 3'),
          createTopic('分支主题 4')
        ]
      }
    })
  };
}

export function createEmptyWorkbook(title = '中心主题'): Workbook {
  const sheet = createDefaultSheet('思维导图');
  sheet.rootTopic.title = title;
  return {
    id: makeId('wb'),
    sourceFormat: 'mm',
    activeSheetId: sheet.id,
    sheets: [sheet],
    resources: {},
    embeddedCustomMarkers: []
  };
}

export interface TemplateInfo {
  id: string;
  name: string;
  description: string;
  structure: StructureType;
  themeId: string;
  badge: string;
}

export const TEMPLATE_LIST: TemplateInfo[] = [
  { id: 'classic-mindmap', name: '经典思维导图', description: '左右均衡发散结构，适用于知识整理与方案梳理', structure: 'mind-map', themeId: 'sky-minimal', badge: '通用' },
  { id: 'product-roadmap', name: '产品研发规划', description: '包含外框、概要、自定义标记与联系线的标准规划模板', structure: 'mind-map', themeId: 'sky-minimal', badge: '标准' },
  { id: 'project-timeline', name: '项目里程碑时间轴', description: '沿水平时间轴按阶段排列关键交付节点', structure: 'timeline-horizontal', themeId: 'cyber-indigo', badge: '时间轴' },
  { id: 'org-chart', name: '组织架构图', description: '自顶向下展示部门职责与汇报层级关系', structure: 'org-down', themeId: 'classic-blue', badge: '架构' },
  { id: 'fishbone-rca', name: '鱼骨根因分析图', description: '按维度逐层拆解问题成因，用于复盘与质量分析', structure: 'fishbone-left', themeId: 'warm-amber', badge: '鱼骨图' },
  { id: 'swot-matrix', name: 'SWOT 战略分析', description: '优势、劣势、机会与威胁四象限结构梳理', structure: 'quadrant', themeId: 'morandi-mist', badge: '四象限' },
  { id: 'comparison-matrix', name: '方案对比矩阵', description: '按维度逐行对比多个候选方案的特性、成本与风险', structure: 'matrix', themeId: 'classic-blue', badge: '矩阵' },
  { id: 'weekly-meeting', name: '工作例会纪要', description: '记录阶段进展、风险事项、决议与后续行动计划', structure: 'tree-right', themeId: 'forest-mint', badge: '树形图' },
  { id: 'book-notes', name: '阅读笔记', description: '梳理章节脉络、核心观点、原文摘录与思考总结', structure: 'mind-map', themeId: 'vintage-craft', badge: '笔记' }
];

export function createWorkbookFromTemplate(templateId: string): Workbook {
  if (templateId === 'product-roadmap') {
    const tArch = createTopic('系统架构', {
      markers: ['priority-1', 'custom:grp-status:active'],
      labels: ['技术方案'],
      notes: { plain: '明确核心模块职责划分、接口协议定义与扩展机制。' },
      boundaries: [{ id: makeId('bnd'), range: [0, 1], title: '基础模块' }],
      summaries: [{ id: makeId('sum'), range: [0, 1], topicId: 't-sum-arch' }],
      children: {
        attached: [
          createTopic('视图渲染模块', { markers: ['task-done'] }),
          createTopic('数据模型与布局', { markers: ['task-half'] }),
          createTopic('交互事件处理', { markers: ['flag-green'] })
        ],
        summary: [
          createTopic('基础架构定型', { id: 't-sum-arch', markers: ['symbol-right'] })
        ]
      }
    });

    const tFormats = createTopic('文档规范', {
      id: 't-formats',
      markers: ['priority-2'],
      labels: ['数据交换'],
      notes: { plain: '规范默认文档格式及跨工具导入导出兼容标准。' },
      children: {
        attached: [
          createTopic('FreeMind (.mm) 标准读写', { markers: ['task-done'] }),
          createTopic('XMind 格式结构兼容', { markers: ['task-done'] }),
          createTopic('图像与办公文档导出', { markers: ['task-quarter'] })
        ]
      }
    });

    const tMarkers = createTopic('标记体系', {
      id: 't-markers',
      markers: ['custom:grp-biz:focus'],
      labels: ['分类管理'],
      children: {
        attached: [
          createTopic('标准内置符号分类'),
          createTopic('自定义徽章与矢量图标'),
          createTopic('分组互斥状态管理')
        ]
      }
    });

    const tDelivery = createTopic('版本交付', {
      markers: ['flag-blue'],
      labels: ['发布计划'],
      children: {
        attached: [
          createTopic('多平台客户端打包'),
          createTopic('服务端部署与静态构建'),
          createTopic('集成测试与质量验收')
        ]
      }
    });

    const sheet1: Sheet = {
      id: makeId('sheet'),
      title: '产品研发规划',
      themeId: 'sky-minimal',
      rainbowBranches: true,
      taperedLines: true,
      relationships: [
        { id: makeId('rel'), end1Id: 't-formats', end2Id: 't-markers', title: '元数据映射' }
      ],
      rootTopic: createTopic('产品研发规划', {
        structure: 'mind-map',
        markers: ['star-orange'],
        labels: ['年度计划'],
        notes: { plain: '年度需求规划、系统架构设计与研发交付排期说明。' },
        children: {
          attached: [tArch, tFormats, tMarkers, tDelivery],
          detached: [
            createTopic('补充说明：待评估议题', {
              position: { x: -340, y: 220 },
              markers: ['symbol-exclam']
            })
          ]
        }
      })
    };

    const sheet2: Sheet = {
      id: makeId('sheet'),
      title: '问题复盘分析',
      themeId: 'warm-amber',
      rainbowBranches: true,
      taperedLines: false,
      relationships: [],
      rootTopic: createTopic('性能瓶颈归因分析', {
        structure: 'fishbone-left',
        markers: ['priority-1'],
        children: {
          attached: [
            createTopic('渲染流程', {
              children: { attached: [createTopic('节点重排开销'), createTopic('视口外区域绘制')] }
            }),
            createTopic('布局计算', {
              children: { attached: [createTopic('同步测量耗时'), createTopic('子树尺寸缓存缺失')] }
            }),
            createTopic('状态更新', {
              children: { attached: [createTopic('变更通知粒度过粗')] }
            }),
            createTopic('文件读写', {
              children: { attached: [createTopic('附件资源未延迟加载')] }
            })
          ]
        }
      })
    };

    return {
      id: makeId('wb'),
      sourceFormat: 'mm',
      activeSheetId: sheet1.id,
      sheets: [sheet1, sheet2],
      resources: {},
      embeddedCustomMarkers: [
        {
          id: 'grp-status',
          name: '项目状态',
          selectionMode: 'single',
          markers: [
            { id: 'custom:grp-status:active', groupId: 'grp-status', name: '进行中', kind: 'badge', badge: { shape: 'pill', bgColor: '#4f46e5', textColor: '#ffffff', label: '进行' } },
            { id: 'custom:grp-status:review', groupId: 'grp-status', name: '待评审', kind: 'badge', badge: { shape: 'rounded', bgColor: '#f59e0b', textColor: '#ffffff', label: '评审' } },
            { id: 'custom:grp-status:done', groupId: 'grp-status', name: '已通过', kind: 'badge', badge: { shape: 'circle', bgColor: '#10b981', textColor: '#ffffff', label: '完' } }
          ]
        },
        {
          id: 'grp-biz',
          name: '类别标签',
          selectionMode: 'multiple',
          markers: [
            { id: 'custom:grp-biz:focus', groupId: 'grp-biz', name: '重点项', kind: 'badge', badge: { shape: 'circle', bgColor: '#ef4444', textColor: '#ffffff', label: '重' } },
            { id: 'custom:grp-biz:spec', groupId: 'grp-biz', name: '规范', kind: 'badge', badge: { shape: 'diamond', bgColor: '#8b5cf6', textColor: '#ffffff', label: '规' } }
          ]
        }
      ]
    };
  }

  if (templateId === 'project-timeline') {
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: '项目时间轴',
      themeId: 'cyber-indigo',
      rainbowBranches: true,
      taperedLines: false,
      relationships: [],
      rootTopic: createTopic('Q1–Q4 研发里程碑', {
        structure: 'timeline-horizontal',
        children: {
          attached: [
            createTopic('M1 需求立项', { markers: ['task-done'], children: { attached: [createTopic('技术方案评审'), createTopic('界面设计定稿')] } }),
            createTopic('M2 核心开发', { markers: ['task-3quar'], children: { attached: [createTopic('布局结构实现'), createTopic('文件格式编解码')] } }),
            createTopic('M3 测试验证', { markers: ['task-quarter'], children: { attached: [createTopic('功能集成测试'), createTopic('兼容性验证')] } }),
            createTopic('M4 版本发布', { markers: ['flag-red'], children: { attached: [createTopic('桌面安装包构建'), createTopic('部署文档归档')] } })
          ]
        }
      })
    };
    return { id: makeId('wb'), sourceFormat: 'mm', activeSheetId: sheet.id, sheets: [sheet], resources: {}, embeddedCustomMarkers: [] };
  }

  if (templateId === 'org-chart') {
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: '组织架构图',
      themeId: 'classic-blue',
      rainbowBranches: true,
      taperedLines: false,
      relationships: [],
      rootTopic: createTopic('研发中心', {
        structure: 'org-down',
        children: {
          attached: [
            createTopic('产品设计部', { children: { attached: [createTopic('界面设计组'), createTopic('用户研究组')] } }),
            createTopic('系统研发部', { children: { attached: [createTopic('图形引擎组'), createTopic('基础平台组')] } }),
            createTopic('质量保障部', { children: { attached: [createTopic('自动化测试'), createTopic('性能监控')] } })
          ]
        }
      })
    };
    return { id: makeId('wb'), sourceFormat: 'mm', activeSheetId: sheet.id, sheets: [sheet], resources: {}, embeddedCustomMarkers: [] };
  }

  if (templateId === 'fishbone-rca') {
    const wb = createWorkbookFromTemplate('product-roadmap');
    wb.activeSheetId = wb.sheets[1].id;
    wb.sheets = [wb.sheets[1]];
    return wb;
  }

  if (templateId === 'swot-matrix') {
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: 'SWOT 战略矩阵',
      themeId: 'morandi-mist',
      rainbowBranches: true,
      taperedLines: false,
      relationships: [],
      rootTopic: createTopic('SWOT 战略分析', {
        structure: 'quadrant',
        children: {
          attached: [
            createTopic('S 内部优势', { markers: ['symbol-plus'], children: { attached: [createTopic('技术方案自主可控'), createTopic('开放标准文档格式')] } }),
            createTopic('W 内部劣势', { markers: ['symbol-minus'], children: { attached: [createTopic('生态扩展处于起步期')] } }),
            createTopic('O 外部机会', { markers: ['star-orange'], children: { attached: [createTopic('团队私有化部署需求增长')] } }),
            createTopic('T 外部威胁', { markers: ['symbol-exclam'], children: { attached: [createTopic('同类产品竞争加剧')] } })
          ]
        }
      })
    };
    return { id: makeId('wb'), sourceFormat: 'mm', activeSheetId: sheet.id, sheets: [sheet], resources: {}, embeddedCustomMarkers: [] };
  }

  if (templateId === 'comparison-matrix') {
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: '方案对比矩阵',
      themeId: 'classic-blue',
      rainbowBranches: true,
      taperedLines: false,
      relationships: [],
      rootTopic: createTopic('技术方案对比矩阵', {
        structure: 'matrix',
        children: {
          attached: [
            createTopic('核心能力', {
              children: {
                attached: [
                  createTopic('方案 A：完整本地引擎'),
                  createTopic('方案 B：云端协同优先'),
                  createTopic('方案 C：混合离线架构')
                ]
              }
            }),
            createTopic('实施成本', {
              children: {
                attached: [
                  createTopic('低（复用现有栈）'),
                  createTopic('高（需运维集群）'),
                  createTopic('中（分阶段演进）')
                ]
              }
            }),
            createTopic('安全与合规', {
              children: {
                attached: [
                  createTopic('数据完全本地可控'),
                  createTopic('依赖托管隔离策略'),
                  createTopic('支持私有化按需部署')
                ]
              }
            })
          ]
        }
      })
    };
    return { id: makeId('wb'), sourceFormat: 'mm', activeSheetId: sheet.id, sheets: [sheet], resources: {}, embeddedCustomMarkers: [] };
  }

  if (templateId === 'weekly-meeting') {
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: '工作例会纪要',
      themeId: 'forest-mint',
      rainbowBranches: true,
      taperedLines: false,
      relationships: [],
      rootTopic: createTopic('项目例会纪要', {
        structure: 'tree-right',
        children: {
          attached: [
            createTopic('阶段进展同步', { markers: ['task-done'], children: { attached: [createTopic('完成核心模块开发'), createTopic('完成接口联调验证')] } }),
            createTopic('风险与待决事项', { markers: ['flag-red'], children: { attached: [createTopic('大文档载入性能评估')] } }),
            createTopic('后续行动计划', { markers: ['priority-1'], children: { attached: [createTopic('推进候选版本验收')] } })
          ]
        }
      })
    };
    return { id: makeId('wb'), sourceFormat: 'mm', activeSheetId: sheet.id, sheets: [sheet], resources: {}, embeddedCustomMarkers: [] };
  }

  if (templateId === 'book-notes') {
    const sheet: Sheet = {
      id: makeId('sheet'),
      title: '阅读笔记',
      themeId: 'vintage-craft',
      rainbowBranches: true,
      taperedLines: true,
      relationships: [],
      rootTopic: createTopic('《金字塔原理》阅读笔记', {
        structure: 'mind-map',
        children: {
          attached: [
            createTopic('表达逻辑', { children: { attached: [createTopic('结论先行'), createTopic('以上统下'), createTopic('归类分组')] } }),
            createTopic('分析方法', { children: { attached: [createTopic('SCQA 问题结构'), createTopic('MECE 分类原则')] } }),
            createTopic('应用总结', { children: { attached: [createTopic('使用结构化大纲组织报告')] } })
          ]
        }
      })
    };
    return { id: makeId('wb'), sourceFormat: 'mm', activeSheetId: sheet.id, sheets: [sheet], resources: {}, embeddedCustomMarkers: [] };
  }

  return createEmptyWorkbook('中心主题');
}
