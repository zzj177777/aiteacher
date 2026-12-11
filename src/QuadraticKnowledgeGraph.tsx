import {createKnowledgeGraph} from './KnowledgeGraph';
import {quadraticGroups, quadraticPoints} from './quadraticKnowledge';

export default createKnowledgeGraph({
  groups: quadraticGroups,
  points: quadraticPoints,
  defaultPoint: 'vertex',
  title: '二次函数知识图谱',
  subject: '初中数学',
  description: '从抛物线的形状出发，串起解析式、方程和实际问题。',
  source: 'https://www.moe.gov.cn/srcsite/A26/s8001/202204/W020220510531636118932.pdf#page=64',
});
