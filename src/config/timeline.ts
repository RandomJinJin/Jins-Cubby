/**
 * 时间线内容配置（当前为示例数据）。
 *
 * 年份按升序书写，轨道由内向外依次对应；每个事件是轨道上的一个节点。
 * 只需要改这个文件就能更新整页内容。
 */

export interface TimelineEvent {
  /** 展示用日期，如 "Apr" 或 "Mar 12" */
  date?: string;
  title: string;
  description?: string;
}

export interface TimelineYear {
  year: number | string;
  events: TimelineEvent[];
}

export const TIMELINE: TimelineYear[] = [
  {
    year: 2025,
    events: [
      {
        date: 'Nov',
        title: '一切的开始',
        description: '建立个站想法首次出现',
      },
    ],
  },
    {
    year: 2026,
    events: [
      {
        date: 'Jun 25',
        title: '博客开工',
        description: '第一个 commit，开始搭建个站博客。',
      },
      {
        date: 'Jul 12',
        title: '域名启用',
        description: '买了一块儿试用期为10年的赛博土地。',
      },
      {
        date: 'Jul 14',
        title: '第一篇文章',
        description: '发布第一篇正式博客。',
      },
      {
        date: 'Jul 30',
        title: '设计了3D 路牌主页',
        description: 'wayfinding 路牌页面取代原首页，成为博客入口。',
      },
      {
        date: 'Oct 28',
        title: '设置独立内容仓库',
        description: '主站迁入 Jins-Cubby、项目迁入 LAB，Blog 退为纯博客。',
      },
    ],
  },
];
