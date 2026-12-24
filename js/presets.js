/* 種水與顏色的預設值（頁面與 tools/render.html 共用） */
(function(global){
'use strict';
const ZHONG={
  coarse:{name:'粗豆',grain:.08,water:.15,cotton:.4},
  bean:{name:'細豆',grain:.3,water:.3,cotton:.32},
  glut:{name:'糯種',grain:.45,water:.38,cotton:.3},
  iceglut:{name:'冰糯',grain:.6,water:.55,cotton:.28},
  ice:{name:'冰種',grain:.75,water:.7,cotton:.2},
  hiice:{name:'高冰',grain:.86,water:.83,cotton:.1},
  glass:{name:'玻璃種',grain:.97,water:.96,cotton:.02}
};
const ZHONG_ORDER=['coarse','bean','glut','iceglut','ice','hiice','glass'];
const COLORS=[
  {id:'none',name:'無色',hue:140,sat:0,bright:.9,even:1,cover:1,desc:'白底無色，價值全看種水；玻璃種無色者清透如水。'},
  {id:'qingshui',name:'晴水',hue:165,sat:.26,bright:.9,even:.95,cover:1,desc:'淡而均勻的淺綠、藍綠，像晴天的湖水，種水好時清新雅緻。'},
  {id:'apple',name:'蘋果綠',hue:105,sat:.6,bright:.85,even:.7,cover:.9,desc:'略帶黃調的鮮綠，明亮活潑。'},
  {id:'yang',name:'陽綠',hue:135,sat:.62,bright:.9,even:.8,cover:.95,desc:'鮮陽明亮的綠，濃度略低於帝王綠，很受歡迎。'},
  {id:'imperial',name:'帝王綠',hue:145,sat:.92,bright:.92,even:.95,cover:1,desc:'濃、陽、正、勻俱全的翠綠，配上好種水是綠色的頂點。'},
  {id:'oil',name:'油青',hue:152,sat:.5,bright:.4,even:.9,cover:1,desc:'偏暗、帶灰的綠或藍綠，透明度常不錯，帶油脂光澤。'},
  {id:'float',name:'飄花',hue:185,sat:.6,bright:.55,even:.12,cover:.3,desc:'顏色呈絲狀、團狀「漂浮」在透明底上，常見藍綠色（飄藍花）。'},
  {id:'violet',name:'紫羅蘭',hue:268,sat:.38,bright:.88,even:.75,cover:.9,desc:'粉紫、茄紫、藍紫等，紫色翡翠也稱「春色」。'},
  {id:'yellow',name:'黃翡',hue:33,sat:.58,bright:.86,even:.7,cover:.9,desc:'黃至褐黃色，多由鐵質氧化浸染而成，常見於原石皮下。'},
  {id:'red',name:'紅翡',hue:11,sat:.72,bright:.76,even:.7,cover:.9,desc:'紅至橙紅色，同樣多為鐵質致色，以鮮紅透亮者為佳。'},
  {id:'black',name:'墨翠',hue:145,sat:1,bright:0,even:1,cover:1,desc:'一般光線下漆黑如墨，強光透射時卻呈深綠色（右圖為打燈）。'}
];
global.JadePresets={ZHONG,ZHONG_ORDER,COLORS};
})(window);
