import unittest
from backend.teaching_tools import Registry, Tool, catalog, parameters, lesson
from backend.teaching_tools.presentation import Presentation

class RegistryTests(unittest.IsolatedAsyncioTestCase):
    async def test_independent_extension_and_grants(self):
        registry = Registry()
        async def explain(args, service):
            return await service(args['term'])
        plugin = Tool('dictionary','查术语',
            parameters({'term':dict(type='string',maxLength=8)},['term']), explain,
            service='course_dictionary',rules=((1,'定义','查看定义'),))
        registry.register(plugin)
        with self.assertRaises(ValueError):
            registry.register(plugin)
        scope = registry.select(['dictionary'])
        self.assertEqual(scope.definitions(),[])
        with self.assertRaises(ValueError):
            await scope.call('dictionary',{'term':'极限'})
        async def glossary(text):
            return '定义 '+text
        other = registry.select(['dictionary'],services={'course_dictionary':glossary})
        self.assertEqual(other.suggest('求定义')['suggestion'],'dictionary')
        self.assertEqual(await other.call('dictionary',{'term':'极限'}),'定义 极限')
        for bad in ({},{'term':'极限','service':'wrong'},{'term':1}):
            with self.assertRaises(ValueError):
                await other.call('dictionary',bad)
        self.assertFalse(scope.tools)

    async def test_shared_lab_cannot_replace_visible_operands(self):
        registers=catalog.select(['bind_lab'],services={'board':lambda:['$2x^2+6xy+y^2$']})
        self.assertEqual(registers.run('bind_lab',dict(kind='form',values=[9,9,9]))['values'],[2,6,1])
        self.assertEqual(catalog.select(['bind_lab']).definitions(),[])

    async def test_visual_allowlist_not_bypassed_by_automatic_matrix(self):
        tools=catalog.select(['draw_function'])
        items,_=lesson.prepare([],dict(mode='auto',matrix=[[1,2],[3,4]]),granted=tools)
        self.assertFalse(items)
        with self.assertRaises(ValueError):
            tools.run('verify',{'query':'求和'})
        self.assertEqual(len(catalog.select(['recall','verify','observe']).definitions()),1)
        self.assertTrue(catalog.select(['verify']).run('verify',
            {'query':'计算','board':['$2+2$'],'check':'arithmetic'})['result']==4)


class PresentationTests(unittest.TestCase):
    def show(self,turn,raw=None,action='举例',board=()):
        return turn.render(raw,action=action,board=board,title='示范')

    def test_same_source_change_method_and_row(self):
        goal='求行列式 [[1,2],[3,4]]'
        v,_=self.show(Presentation(objective=goal,request='按第二行展开'))
        self.assertEqual(v['demo']['expansion']['col'],1)
        self.assertTrue(v['demo']['expansion']['byRow'])
        turn=Presentation(objective='行列式',request='换一种解法',previous=dict(stem=v['stem'],method='expand'))
        w,_=self.show(turn,dict(tool='matrix_demo',matrix=[[9,9],[9,9]],method='expand'))
        self.assertEqual(w['matrix'],v['matrix'])
        self.assertEqual(w['demo']['method'],'reduce')
        self.assertNotEqual(w['id'],v['id'])
        invalid,warning=self.show(turn,board=['[[5,6],[7,8]]'])
        self.assertFalse(invalid)
        self.assertIn('不一致',warning)

    def test_numeric_form_and_inverse(self):
        v,_=self.show(Presentation(objective='二次型写成对称矩阵，例题 2x²+6xy+y²'),dict(tool='matrix_demo'))
        self.assertIn(r'2&3\\3&1',v['demo']['steps'][-1]['formulas'][0])
        v,_=self.show(Presentation(objective='求逆矩阵 [[1,2],[3,4]]',request='请演示'))
        self.assertTrue(v['demo']['steps'][-1]['formulas'][0].startswith('A^{-1}'))
        self.assertNotIn('cases',v['demo'])

    def test_no_answer_leaks_or_fabricated_examples(self):
        spec=dict(tool='matrix_demo',matrix=[[1,2],[3,4]])
        for pending,request,action in [(True,'演示','答疑'),(False,'只用文字','讲解'),
                                       (False,'请只给提示','补讲'),(False,'演示','提问')]:
            turn=Presentation(objective='求逆矩阵 [[1,2],[3,4]]',request=request,pending=pending)
            self.assertEqual(self.show(turn,spec,action),(None,None))
        v,warning=self.show(Presentation(objective='求逆矩阵'),spec)
        self.assertFalse(v)
        self.assertTrue(warning)
        self.assertEqual(self.show(Presentation(objective='矩阵的定义')),(None,None))

    def test_automatic_example_only_once(self):
        turn=Presentation(objective='二阶行列式')
        visual,_=self.show(turn,board=['[[1,2],[3,4]]'])
        self.assertEqual(visual['matrix'],[['1','2'],['3','4']])
        self.assertEqual(self.show(turn,False,board=['[[1,2],[3,4]]']),(None,None))
        later=Presentation(objective='二阶行列式',previous=dict(stem=visual['stem'],method='expand'))
        self.assertEqual(self.show(later,board=['[[1,2],[3,4]]']),(None,None))

    def test_invalid_spec_only_loses_its_visual(self):
        turn=Presentation(objective='画函数图像')
        self.assertEqual(turn.brief()['suggestion'],'draw_function')
        for spec in [dict(tool='draw_function',expression='eval(x)'),dict(tool='observe'),dict(tool=['foo'])]:
            v,warning=self.show(turn,spec)
            self.assertFalse(v)
            self.assertTrue(warning)
        v,_=self.show(turn,dict(tool='draw_function',expression='x^2'))
        self.assertEqual(v['status'],'validated')
