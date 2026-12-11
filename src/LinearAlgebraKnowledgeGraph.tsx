import graph from '../backend/resources/knowledge_graphs/linear-algebra.json';
import {createKnowledgeGraph} from './KnowledgeGraph';

export default createKnowledgeGraph({
  groups: graph.groups,
  points: graph.points,
  defaultPoint: 'determinant',
  title: '线性代数知识图谱',
  subject: '大学本科基础',
  description: '按课本六章学习，从行列式与矩阵出发，逐步过渡到方程组、特征值和二次型。',
});
