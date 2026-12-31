export type StructureType =
  | 'mind-map'
  | 'logic-right'
  | 'logic-left'
  | 'org-down'
  | 'org-up'
  | 'tree-right'
  | 'fishbone-left'
  | 'fishbone-right'
  | 'timeline-horizontal'
  | 'timeline-vertical'
  | 'brace-right'
  | 'tree-table'
  | 'quadrant'
  | 'matrix';

export type NumberingFormat = 'none' | 'decimal' | 'roman' | 'alpha';

export type LayoutDensity = 'compact' | 'normal' | 'relaxed';

export interface TopicCallout {
  id: string;
  title: string;
  fill?: string;
  stroke?: string;
  textColor?: string;
  position?: { x: number; y: number };
}

export interface TopicEquation {
  latex: string;
  displayMode?: boolean;
}

export interface TopicAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  resourceId: string;
}

export type TaskStatus = 'todo' | 'in-progress' | 'done' | 'blocked';

export interface TopicTask {
  status?: TaskStatus;
  progress?: number; // 0-100
  startDate?: string; // YYYY-MM-DD
  dueDate?: string; // YYYY-MM-DD
  assignee?: string;
  priority?: 1 | 2 | 3 | 4;
  effortHours?: number;
  autoRollup?: boolean;
  dependsOn?: string[]; // predecessor topic IDs
  isMilestone?: boolean;
}

export interface ResolvedTaskInfo {
  hasExplicitTask: boolean;
  isRolledUp: boolean;
  status: TaskStatus;
  progress: number; // 0-100
  startDate?: string;
  dueDate?: string;
  assignee?: string;
  priority?: 1 | 2 | 3 | 4;
  effortHours: number;
  totalSubtasks: number;
  completedSubtasks: number;
  isOverdue: boolean;
  dependsOn?: string[];
  isMilestone?: boolean;
}

export interface TopicFilterCriteria {
  query?: string;
  markers?: string[];
  labels?: string[];
  taskStatuses?: TaskStatus[];
  priorities?: Array<1 | 2 | 3 | 4>;
  assignee?: string;
  onlyOverdue?: boolean;
  onlyWithNotes?: boolean;
  onlyWithLinks?: boolean;
  onlyWithEquations?: boolean;
  mode: 'spotlight' | 'isolate';
}

export interface TopicComment {
  id: string;
  author: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
  resolved?: boolean;
  mentions?: string[];
  parentId?: string;
}

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  opacity?: number;
  angle?: number;
  fontSize?: number;
  color?: string;
}

export type NodeShape =
  | 'rounded-rect'
  | 'rect'
  | 'capsule'
  | 'ellipse'
  | 'diamond'
  | 'underline'
  | 'none';

export type LineStyle =
  | 'bezier'
  | 'curve-tapered'
  | 'arc'
  | 'rounded-elbow'
  | 'polyline'
  | 'chamfer'
  | 'straight'
  | 'dashed'
  | 'dotted';

export type RelationshipLineType =
  | 'bezier'
  | 'straight'
  | 'polyline'
  | 'rounded-elbow';

export interface TopicStyle {
  shape?: NodeShape;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  textColor?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textDecoration?: 'none' | 'line-through' | 'underline';
  textAlign?: 'left' | 'center' | 'right';
  lineStyle?: LineStyle;
  lineColor?: string;
  lineWidth?: number;
  paddingX?: number;
  paddingY?: number;
  maxWidth?: number;
}

export interface TopicImage {
  resourceId: string;
  width: number;
  height: number;
  align?: 'top' | 'left' | 'right' | 'bottom';
}

export interface Boundary {
  id: string;
  range: [number, number];
  title?: string;
  shape?: 'rounded-rect' | 'rect' | 'wave' | 'scallop';
  fill?: string;
  stroke?: string;
  strokeDasharray?: string;
}

export interface Summary {
  id: string;
  range: [number, number];
  topicId: string;
  braceStyle?: 'curly' | 'round' | 'square';
  stroke?: string;
}

export interface Relationship {
  id: string;
  end1Id: string;
  end2Id: string;
  title?: string;
  lineType?: RelationshipLineType;
  controlPoint1?: { x: number; y: number };
  controlPoint2?: { x: number; y: number };
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  end1Arrow?: 'none' | 'arrow' | 'dot' | 'diamond';
  end2Arrow?: 'none' | 'arrow' | 'dot' | 'diamond';
}

export interface Topic {
  id: string;
  title: string;
  structure?: StructureType;
  folded?: boolean;
  style?: TopicStyle;
  markers?: string[];
  labels?: string[];
  notes?: {
    plain: string;
    markdown?: string;
    html?: string;
  };
  href?: string;
  topicLinkId?: string;
  image?: TopicImage;
  equation?: TopicEquation;
  callout?: TopicCallout;
  attachments?: TopicAttachment[];
  task?: TopicTask;
  comments?: TopicComment[];
  position?: { x: number; y: number };
  side?: 'left' | 'right';
  children: {
    attached: Topic[];
    detached?: Topic[];
    summary?: Topic[];
  };
  boundaries?: Boundary[];
  summaries?: Summary[];
  extensions?: Record<string, unknown>;
}

export type BadgeShape = 'circle' | 'rounded' | 'pill' | 'diamond' | 'hexagon' | 'flag';

export interface CustomMarkerDef {
  id: string;
  groupId: string;
  name: string;
  kind: 'badge' | 'svg' | 'image';
  badge?: {
    shape: BadgeShape;
    bgColor: string;
    borderColor?: string;
    textColor: string;
    label?: string;
    iconName?: string;
  };
  svgContent?: string;
  dataUrl?: string;
}

export interface CustomMarkerGroup {
  id: string;
  name: string;
  selectionMode: 'single' | 'multiple';
  markers: CustomMarkerDef[];
}

export interface BuiltinMarkerItem {
  id: string;
  groupId: string;
  name: string;
  freeMindIcon?: string;
  xmindId: string;
  svg: string;
  width?: number;
}

export interface BuiltinMarkerGroup {
  id: string;
  name: string;
  selectionMode: 'single' | 'multiple';
  items: BuiltinMarkerItem[];
}

export interface ThemeLevelStyle {
  shape: NodeShape;
  fill: string;
  stroke: string;
  strokeWidth: number;
  textColor: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  lineStyle: LineStyle;
  lineWidth: number;
  paddingX: number;
  paddingY: number;
}

export interface ThemeConfig {
  id: string;
  name: string;
  description: string;
  isDarkCanvas?: boolean;
  backgroundColor: string;
  palette: string[];
  root: ThemeLevelStyle;
  mainBranch: ThemeLevelStyle;
  subTopic: ThemeLevelStyle;
  floatingTopic: ThemeLevelStyle;
  summaryTopic: ThemeLevelStyle;
  boundaryFill: string;
  boundaryStroke: string;
  relationshipStroke: string;
}

export interface Sheet {
  id: string;
  title: string;
  rootTopic: Topic;
  relationships: Relationship[];
  themeId: string;
  themeOverrides?: Partial<ThemeConfig>;
  nodeShape?: NodeShape;
  lineStyle?: LineStyle;
  rainbowBranches?: boolean;
  taperedLines?: boolean;
  sketchMode?: boolean;
  autoNumbering?: NumberingFormat;
  layoutDensity?: LayoutDensity;
  backgroundColor?: string;
}

export interface ResourceEntry {
  mimeType: string;
  dataUrl: string;
}

export interface Workbook {
  id: string;
  filePath?: string;
  sourceFormat?: 'mm' | 'xmind' | 'opml' | 'md' | 'canvas';
  activeSheetId: string;
  sheets: Sheet[];
  resources: Record<string, ResourceEntry>;
  embeddedCustomMarkers: CustomMarkerGroup[];
}

export interface ResolvedNodeStyle {
  shape: NodeShape;
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  textDecoration: 'none' | 'line-through' | 'underline';
  textAlign: 'left' | 'center' | 'right';
  lineStyle: LineStyle;
  lineColor: string;
  lineWidth: number;
  paddingX: number;
  paddingY: number;
  maxWidth?: number;
  branchColor: string;
}

export interface LayoutNode {
  id: string;
  topic: Topic;
  parentId: string | null;
  depth: number;
  branchIndex: number;
  isSummary: boolean;
  isDetached: boolean;
  side: -1 | 0 | 1;
  effectiveStructure: StructureType;
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
  textWidth: number;
  textHeight: number;
  markersWidth: number;
  imageRect: { x: number; y: number; w: number; h: number } | null;
  equationRect?: { x: number; y: number; w: number; h: number } | null;
  numberPrefix?: string;
  textOffsetX: number;
  textOffsetY: number;
  labelsHeight: number;
  hasNote: boolean;
  hasHref: boolean;
  hasTopicLink?: boolean;
  attachmentCount?: number;
  commentCount?: number;
  taskInfo?: ResolvedTaskInfo;
  taskBarHeight?: number;
  foldedCount: number;
  pluginBadges?: Array<{ text: string; bgColor: string; textColor: string }>;
  style: ResolvedNodeStyle;
}

export interface LayoutEdge {
  id: string;
  fromId: string;
  toId: string;
  path: string;
  isFilledTapered: boolean;
  color: string;
  width: number;
  strokeDasharray?: string;
  markerDot?: { x: number; y: number; r: number; color: string };
  markerEndArrow?: boolean;
}

export interface LayoutBoundary {
  id: string;
  parentId: string;
  range: [number, number];
  title?: string;
  decorative?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  path: string;
  fill: string;
  stroke: string;
  strokeDasharray?: string;
}

export interface LayoutSummary {
  id: string;
  parentId: string;
  range: [number, number];
  topicId: string;
  bracePath: string;
  connectorPath?: string;
  stroke: string;
}

export interface LayoutRelationship {
  id: string;
  relationship: Relationship;
  path: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cp1: { x: number; y: number };
  cp2: { x: number; y: number };
  labelPos: { x: number; y: number };
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
}

export interface LayoutCallout {
  id: string;
  topicId: string;
  callout: TopicCallout;
  x: number;
  y: number;
  width: number;
  height: number;
  path: string;
  fill: string;
  stroke: string;
  textColor: string;
  lines: string[];
}

export interface LayoutResult {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  boundaries: LayoutBoundary[];
  summaries: LayoutSummary[];
  relationships: LayoutRelationship[];
  callouts?: LayoutCallout[];
  nodeMap: Record<string, LayoutNode>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}
