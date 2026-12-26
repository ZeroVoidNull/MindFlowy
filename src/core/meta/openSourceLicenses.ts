export type LicenseKey = 'MIT' | 'ISC' | 'Apache-2.0';

export interface AppLicenseInfo {
  name: string;
  version: string;
  spdx: 'Apache-2.0';
  licenseKey: LicenseKey;
  licenseTitle: string;
  copyright: string;
  repositoryUrl: string;
  licenseUrl: string;
}

export const APP_LICENSE_INFO: AppLicenseInfo = {
  name: 'MindFlowy',
  version: '2.0.0',
  spdx: 'Apache-2.0',
  licenseKey: 'Apache-2.0',
  licenseTitle: 'Apache License 2.0',
  copyright: 'Copyright 2026 ZeroVoidNull',
  repositoryUrl: 'https://github.com/ZeroVoidNull/MindFlowy',
  licenseUrl: 'https://github.com/ZeroVoidNull/MindFlowy/blob/main/LICENSE'
};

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
  'Apache-2.0': {
    id: 'Apache-2.0',
    title: 'Apache License, Version 2.0',
    spdxId: 'Apache-2.0',
    summary: '包含明确专利授权与版权声明保留要求的宽松开源许可协议（MindFlowy 本体亦采用本协议）。',
    body: `                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS`
  },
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
    version: '11.2.15',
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
    version: '5.12.1',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright (c) 2017 Amit Kumar Gupta',
    role: '纯 JavaScript XML 解析与构建库，用于 FreeMind .mm、XMind 8 XML 与 OPML 读写。',
    url: 'https://github.com/NaturalIntelligence/fast-xml-parser'
  },
  {
    name: 'lucide-react',
    version: '1.94.0',
    spdx: 'ISC',
    licenseKey: 'ISC',
    category: 'runtime',
    copyright: 'Copyright (c) 2026 Lucide Icons and Contributors; Copyright (c) 2013-present Cole Bemis',
    role: '标准矢量图标库，用于工具栏、标题栏与面板界面图标渲染。',
    url: 'https://lucide.dev/'
  },
  {
    name: 'nanoid',
    version: '6.0.2',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'runtime',
    copyright: 'Copyright 2017 Andrey Sitnik',
    role: '高强度随机标识符生成器，用于节点、外框、概要与画布唯一 ID 分配。',
    url: 'https://github.com/ai/nanoid'
  },
  {
    name: 'electron',
    version: '45.7.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc.',
    role: '跨平台桌面应用运行时，提供 Windows、Linux 与 macOS 原生窗口及文件能力。',
    url: 'https://github.com/electron/electron'
  },
  {
    name: 'electron-vite',
    version: '6.0.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2022, Alex Wei',
    role: '面向 Electron 主进程、预加载脚本与渲染进程的构建工具链。',
    url: 'https://electron-vite.org/'
  },
  {
    name: 'electron-builder',
    version: '26.18.0',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2015 Loopline Systems',
    role: '桌面端安装包打包工具，负责生成 Windows 安装包、Linux AppImage/deb/rpm 与 macOS DMG。',
    url: 'https://github.com/electron-userland/electron-builder'
  },
  {
    name: 'vite',
    version: '8.4.4',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2019-present, VoidZero Inc. and Vite contributors',
    role: '前端模块开发服务器与静态资源打包工具（含 Web 自部署构建）。',
    url: 'https://vite.dev/'
  },
  {
    name: '@vitejs/plugin-react',
    version: '5.2.0',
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
    version: '7.0.2',
    spdx: 'Apache-2.0',
    licenseKey: 'Apache-2.0',
    category: 'toolchain',
    copyright: 'Copyright (c) Microsoft Corporation',
    role: '静态类型检查与语言编译器，保障布局引擎与编解码器类型安全。',
    url: 'https://www.typescriptlang.org/'
  },
  {
    name: 'esbuild',
    version: '0.28.2',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2020 Evan Wallace',
    role: '高性能打包器，用于构建 Node.js 自部署服务端产物。',
    url: 'https://github.com/evanw/esbuild'
  },
  {
    name: 'vitest',
    version: '5.1.2',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) 2021-Present VoidZero Inc. and Vitest contributors',
    role: '单元测试框架，用于验证布局算法、编解码往返、拖拽吸附与滚轮逻辑。',
    url: 'https://vitest.dev/'
  },
  {
    name: '@types/node',
    version: '26.6.12',
    spdx: 'MIT',
    licenseKey: 'MIT',
    category: 'toolchain',
    copyright: 'Copyright (c) Microsoft Corporation.',
    role: 'Node.js 运行时 API 的 TypeScript 类型定义包。',
    url: 'https://github.com/DefinitelyTyped/DefinitelyTyped'
  },
  {
    name: '@types/react',
    version: '19.3.4',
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
