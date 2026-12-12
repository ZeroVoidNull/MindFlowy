export type LicenseKey = 'MIT' | 'ISC' | 'Apache-2.0';

export interface OpenSourcePackage {
  name: string;
  version: string;
  spdx: string;
  licenseKey: LicenseKey;
  dualLicenseNote?: string;
  category: 'runtime' | 'toolchain';
  copyright: string;
  role: string;
  url: string;
}

export interface FormatReference {
  id: string;
  name: string;
  specification: string;
  description: string;
}

export interface LicenseTextEntry {
  id: LicenseKey;
  title: string;
  spdxId: string;
  summary: string;
  body: string;
}

export const LICENSE_TEXTS: Record<LicenseKey, LicenseTextEntry> = {
  MIT: {
    id: 'MIT',
    title: 'MIT License',
    spdxId: 'MIT',
    summary: '宽松自由软件许可协议，允许使用、复制、修改、合并、发布、分发与再许可，需保留版权声明与本许可声明。',
    body: `MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`
  },
  ISC: {
    id: 'ISC',
    title: 'ISC License',
    spdxId: 'ISC',
    summary: '与 MIT 等效的宽松许可协议，允许出于任何目的使用、复制、修改与分发，需保留版权声明与本许可声明。',
    body: `ISC License

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`
  },
  'Apache-2.0': {
    id: 'Apache-2.0',
    title: 'Apache License, Version 2.0',
    spdxId: 'Apache-2.0',
    summary: '包含明确专利授权与版权声明保留要求的宽松开源许可协议。',
    body: `Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

1. Definitions.
"License" shall mean the terms and conditions for use, reproduction, and distribution as defined by Sections 1 through 9 of this document.
"Licensor" shall mean the copyright owner or entity authorized by the copyright owner that is granting the License.
"Legal Entity" shall mean the union of the acting entity and all other entities that control, are controlled by, or are under common control with that entity.
"You" (or "Your") shall mean an individual or Legal Entity exercising permissions granted by this License.
"Source" form shall mean the preferred form for making modifications, including but not limited to software source code, documentation source, and configuration files.
"Object" form shall mean any form resulting from mechanical transformation or translation of a Source form.
"Work" shall mean the work of authorship, whether in Source or Object form, made available under the License.
"Derivative Works" shall mean any work, whether in Source or Object form, that is based on (or derived from) the Work.
"Contribution" shall mean any work of authorship intentionally submitted to Licensor for inclusion in the Work.
"Contributor" shall mean Licensor and any individual or Legal Entity on behalf of whom a Contribution has been received by Licensor.

2. Grant of Copyright License. Subject to the terms and conditions of this License, each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable copyright license to reproduce, prepare Derivative Works of, publicly display, publicly perform, sublicense, and distribute the Work and such Derivative Works in Source or Object form.

3. Grant of Patent License. Subject to the terms and conditions of this License, each Contributor hereby grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free, irrevocable patent license to make, have made, use, offer to sell, sell, import, and otherwise transfer the Work.

4. Redistribution. You may reproduce and distribute copies of the Work or Derivative Works thereof in any medium, with or without modifications, and in Source or Object form, provided that you give recipients a copy of this License, retain all copyright, patent, trademark, and attribution notices, and indicate any modified files.

5. Submission of Contributions. Unless You explicitly state otherwise, any Contribution intentionally submitted for inclusion in the Work shall be under the terms and conditions of this License.

6. Trademarks. This License does not grant permission to use the trade names, trademarks, service marks, or product names of the Licensor.

7. Disclaimer of Warranty. Licensor provides the Work on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.

8. Limitation of Liability. In no event and under no legal theory shall any Contributor be liable to You for damages.

9. Accepting Warranty or Additional Liability. You may choose to offer support, warranty, or indemnity obligations on Your own behalf and sole responsibility.

END OF TERMS AND CONDITIONS`
  }
};

export const OPEN_SOURCE_PACKAGES: OpenSourcePackage[] = [
  {
    name: 'react',
    version: '19.3.1',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright (c) Meta Platforms, Inc. and affiliates.',
    role: '声明式前端组件框架，用于构建编辑器工作台、设置与面板界面。',
    url: 'https://react.dev/'
  },
  {
    name: 'react-dom',
    version: '19.3.1',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright (c) Meta Platforms, Inc. and affiliates.',
    role: 'React 浏览器与 Electron 渲染进程 DOM 挂载支持库。',
    url: 'https://react.dev/'
  },
  {
    name: 'zustand',
    version: '5.1.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright (c) 2019 Paul Henschel',
    role: '轻量级状态管理库，负责导图文档、界面视图、标记与插件状态存储。',
    url: 'https://github.com/pmndrs/zustand'
  },
  {
    name: 'immer',
    version: '10.2.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright (c) 2017 Michel Weststrate',
    role: '基于结构共享与 Patch 的不可变数据更新引擎，支撑撤销/重做历史栈。',
    url: 'https://github.com/immerjs/immer'
  },
  {
    name: 'jszip',
    version: '3.10.2',
    spdx: 'MIT OR GPL-3.0-or-later',
    licenseKey: 'MIT',
    dualLicenseNote: '采用 MIT / GPL-3.0 双重许可，本项目依据 MIT 协议选用。',
    category: 'runtime',
    copyright: 'Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso',
    role: 'ZIP 归档读写库，用于 .xmind 压缩包与 .docx OpenXML 文档解析与打包。',
    url: 'https://github.com/Stuk/jszip'
  },
  {
    name: 'fast-xml-parser',
    version: '4.5.7',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright (c) 2017 Amit Kumar Gupta',
    role: '纯 JavaScript XML 解析与构建库，用于 FreeMind .mm、XMind 8 XML 与 OPML 读写。',
    url: 'https://github.com/NaturalIntelligence/fast-xml-parser'
  },
  {
    name: 'lucide-react',
    version: '0.475.0',
    spdx: 'ISC',
    licenseKey: 'ISC',
    category: 'runtime',
    copyright: 'Copyright (c) Cole Bemis 2013-2022 (Feather) & Lucide Contributors 2022',
    role: '标准矢量图标库，用于工具栏、标题栏与面板界面图标渲染。',
    url: 'https://lucide.dev/'
  },
  {
    name: 'nanoid',
    version: '5.1.16',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright 2017 Andrey Sitnik',
    role: '高强度随机标识符生成器，用于节点、外框、概要与画布唯一 ID 分配。',
    url: 'https://github.com/ai/nanoid'
  },
  {
    name: 'electron',
    version: '34.5.8',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Electron contributors',
    role: '跨平台桌面应用运行时，提供 Windows、Linux 与 macOS 原生窗口及文件能力。',
    url: 'https://github.com/electron/electron'
  },
  {
    name: 'electron-vite',
    version: '3.1.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2022, Alex Wei',
    role: '面向 Electron 主进程、预加载脚本与渲染进程的构建工具链。',
    url: 'https://electron-vite.org/'
  },
  {
    name: 'electron-builder',
    version: '25.1.8',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2015 Loopline Systems',
    role: '桌面端安装包打包工具，负责生成 Windows 安装包、Linux AppImage/deb/rpm 与 macOS DMG。',
    url: 'https://github.com/electron-userland/electron-builder'
  },
  {
    name: 'vite',
    version: '6.4.6',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2019-present, VoidZero Inc. and Vite contributors',
    role: '前端模块开发服务器与静态资源打包工具（含 Web 自部署构建）。',
    url: 'https://vite.dev/'
  },
  {
    name: '@vitejs/plugin-react',
    version: '4.7.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2019-present, Yuxi (Evan) You and Vite contributors',
    role: 'Vite 官方 React JSX 编译与热更新插件。',
    url: 'https://github.com/vitejs/vite-plugin-react'
  },
  {
    name: 'tailwindcss',
    version: '4.3.5',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Tailwind Labs, Inc.',
    role: '原子化 CSS 样式框架，用于构建工作台布局与响应式组件样式。',
    url: 'https://tailwindcss.com/'
  },
  {
    name: '@tailwindcss/vite',
    version: '4.3.5',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Tailwind Labs, Inc.',
    role: 'Tailwind CSS v4 Vite 编译集成插件。',
    url: 'https://tailwindcss.com/'
  },
  {
    name: 'typescript',
    version: '5.9.3',
    spdx: 'Apache-2.0',
    licenseKey: 'Apache-2.0',
    category: 'toolchain',
    copyright: 'Copyright (c) Microsoft Corporation',
    role: '静态类型检查与语言编译器，保障布局引擎与编解码器类型安全。',
    url: 'https://www.typescriptlang.org/'
  },
  {
    name: 'esbuild',
    version: '0.25.12',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2020 Evan Wallace',
    role: '高性能打包器，用于构建 Node.js 自部署服务端产物。',
    url: 'https://github.com/evanw/esbuild'
  },
  {
    name: 'vitest',
    version: '3.2.7',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2021-Present Vitest Team',
    role: '单元测试框架，用于验证布局算法、编解码往返、拖拽吸附与滚轮逻辑。',
    url: 'https://vitest.dev/'
  },
  {
    name: '@types/node',
    version: '22.20.5',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Microsoft Corporation.',
    role: 'Node.js 运行时 API 的 TypeScript 类型定义包。',
    url: 'https://github.com/DefinitelyTyped/DefinitelyTyped'
  },
  {
    name: '@types/react',
    version: '19.3.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Microsoft Corporation.',
    role: 'React 库的 TypeScript 类型定义包。',
    url: 'https://github.com/DefinitelyTyped/DefinitelyTyped'
  },
  {
    name: '@types/react-dom',
    version: '19.3.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Microsoft Corporation.',
    role: 'ReactDOM 库的 TypeScript 类型定义包。',
    url: 'https://github.com/DefinitelyTyped/DefinitelyTyped'
  }
];

export const FORMAT_SPEC_REFERENCES: FormatReference[] = [
  {
    id: 'freemind-mm',
    name: 'FreeMind (.mm)',
    specification: 'FreeMind XML Schema v1.0.1',
    description: '本应用默认采用的开放文档交换格式，用于保存主题层级、图标、备注与扩展挂钩元数据。'
  },
  {
    id: 'opml',
    name: 'OPML 2.0 (.opml)',
    specification: 'Outline Processor Markup Language 2.0',
    description: '标准 XML 大纲交换规范，用于跨大纲与笔记工具的数据导入与导出。'
  },
  {
    id: 'ooxml',
    name: 'Word OpenXML (.docx)',
    specification: 'ECMA-376 / ISO/IEC 29500',
    description: '用于生成包含多级标题结构与嵌入导图图像的标准办公文本文档。'
  },
  {
    id: 'mermaid',
    name: 'Mermaid Mindmap (.mmd)',
    specification: 'Mermaid Mindmap Diagram Syntax',
    description: '用于将导图结构导出为纯文本图表语法片段（由内置扩展提供）。'
  },
  {
    id: 'svg',
    name: 'SVG (.svg)',
    specification: 'W3C Scalable Vector Graphics 1.1 / 2.0',
    description: '用于导图画布渲染以及无损矢量图形文件导出。'
  }
];
