// Keyed by the last visible beat. The next line of working stays hidden.
export const checks = {
  2: {
    question:'如果第二个平方项的系数从三换成五，矩阵右下角应该填几？',
    choices:['2','2.5','5'], answer:'5',
    hints:['先分清这是平方项还是交叉项。','平方项直接填在主对角线上，只有交叉项才需要取半。'],
    explain:'平方项不用取半，右下角直接填五。现在回到原题，右下角还是三。'
  },
  4: {
    question:'紫色的两项相加后，交叉项系数是四。你算出 b 等于几了吗？',
    choices:['1','2','4'], answer:'2',
    hints:['看紫色部分，同一个乘积出现了几次？','两个位置各贡献一个 b，两个 b 相加等于四。'],
    explain:'同一个乘积出现两次，每个位置只贡献总系数的一半。'
  },
  8: {
    question:'第一个顺序主子式大于零。只凭这一条，能确定矩阵正定吗？',
    choices:['能','不能'], answer:'不能',
    hints:['回看上面的判别条件。两个不等式是什么关系？','还要看整个二阶行列式的符号。'],
    explain:'两个条件需要同时成立。我们接着检查第二个。'
  },
  12: {
    question:'对称矩阵的两个问号各填多少？',
    choices:['2','3','6'], answer:'3',
    hints:['想想刚才的四是怎么分给两个位置的。','两个相同的数相加等于六，试着把六平分。'],
    explain:'交叉项系数是六，分到两个位置，每个位置都是三。'
  }
};

export function evaluate(check,command){
  const s=command.replace(/^(?:我觉得|我认为|我选|答案是|各填|填|是|应该填|等于|选|[bB]等于|[bB]=)/,'').replace(/[吧啊呀]$/,'');
  if (check.answer==='不能'){
    if(/^(不能|不行|不可以|不能确定|无法确定|还不能)$/.test(s)) return true;
    if(/^(能|可以|行|能确定|可以确定)$/.test(s)) return false;
    return null;
  }
  if(!/^(?:[零一二两三四五六七八九十]|-?\d+(?:\.\d+)?)$/.test(s))return null;
  const value=Number(s);
  return (Number.isNaN(value)?'零一二三四五六七八九十'.indexOf(s.replace('两','二')):value)===Number(check.answer);
}
