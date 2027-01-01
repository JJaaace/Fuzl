import type { PlaceCandidate } from '@fuzl/planning';
export type Category=Exclude<PlaceCandidate['category'],'any'>;
export type Listing={key:string;category:Category;name:string;raw?:Record<string,unknown>;latOffset?:number};
export const tags:Record<Category,string>={museum:'entertainment.museum',gallery:'entertainment.culture.gallery','arts-centre':'entertainment.culture.arts_centre',bowling:'entertainment.bowling_alley',arcade:'entertainment.amusement_arcade','escape-room':'entertainment.escape_game',cinema:'entertainment.cinema',aquarium:'entertainment.aquarium',planetarium:'entertainment.planetarium',climbing:'entertainment.activity_park.climbing',park:'leisure.park',cafe:'catering.cafe',restaurant:'catering.restaurant'};
const place=(key:string,category:Category,name:string,raw:Record<string,unknown>={}):Listing=>({key,category,name,raw});
export const pool=[
  place('cafe','cafe','Synthetic Coffee',{brand:'Synthetic Coffee'}),place('cafe2','cafe','Synthetic Coffee',{brand:'Synthetic Coffee'}),place('food','restaurant','Synthetic Diner'),
  place('history','museum','Synthetic City History Museum',{fee:'yes',charge:'12 USD/person',museum:'history',indoor:'yes',opening_hours:'Mo-Su 10:00-18:00'}),
  place('illusion','museum','Synthetic Illusion Museum',{indoor:'yes'}),place('expensive','museum','Synthetic Specialty Museum',{fee:'yes',charge:'40 USD/person',indoor:'yes'}),
  place('gallery','gallery','Synthetic Art Gallery',{fee:'no',indoor:'yes',website:'https://example.invalid/gallery'}),
  place('arts','arts-centre','Synthetic Arts Centre',{fee:'yes',charge:'15 USD/person',indoor:'yes'}),
  place('bowling','bowling','Synthetic Bowling',{fee:'yes',charge:'18 USD/person',indoor:'yes'}),
  place('arcade','arcade','Synthetic Arcade',{indoor:'yes',minimum_age:'18',min_age:'18'}),
  place('escape','escape-room','Synthetic Escape Games',{fee:'yes',charge:'25 USD/person',reservation:'required',indoor:'yes'}),
  place('film','cinema','Synthetic Film House',{indoor:'yes'}),place('aquarium','aquarium','Synthetic Aquarium',{fee:'yes',charge:'24 USD/person',indoor:'yes'}),
  place('planetarium','planetarium','Synthetic Planetarium',{fee:'no',indoor:'yes'}),place('climb','climbing','Synthetic Climbing Wall',{indoor:'yes'}),
  place('park','park','Synthetic Grove',{fee:'no',indoor:'no'}),
];
export type Preference={text:string;firm?:boolean;activity?:boolean;person?:0|1;historical?:boolean};
export type QualityCase={id:string;city:string;preferences:Preference[];expected?:Category;forbid?:Category[];only?:string[];min?:number;max?:number;caps?:[number,number];minimum?:number;timing?:'conflict'|'correction';area?:'missing'|'ambiguous';failure?:'partial'|'all';age?:boolean;noPick?:boolean;verify?:'admission'|'unknown-price'|'history'|'holiday'|'duplicates'|'alternatives'};
const pref=(text:string,firm=false,activity=false):Preference=>({text,firm,activity});
// Stable synthetic acceptance cases. Expectations are activity/evidence rules,
// never exact real-world venue names. Each case exercises the same adapters.
export const qualityCases:QualityCase[]=[
  {id:'weekend-indoor-nonfood',city:'Columbus, OH',preferences:[pref('Something indoors is a must.',true),pref('Maybe something different from just getting food.',false,true)],forbid:['park','cafe','restaurant'],min:3,verify:'admission'},
  {id:'indoor-art-or-museum',city:'Columbus, OH',preferences:[
    {...pref('Indoor activity beyond just food, such as an art exhibition or a hands-on museum.',false,true),person:0},
    pref('Indoor art exhibit or interactive museum.',false,true),
  ],only:['history','gallery','food'],expected:'gallery',forbid:['cafe','restaurant'],min:2},
  {id:'beyond-dinner-creative',city:'Portland, OR',preferences:[pref('Something beyond getting dinner, like visiting art exhibitions.',false,true)],only:['gallery','food'],expected:'gallery',forbid:['restaurant'],min:2},
  {id:'art-exhibit-and-dinner',city:'Chicago, IL',preferences:[pref('An art exhibit or dinner both sound good.',false,true)],only:['gallery','food'],expected:'gallery',min:2},
  {id:'food-only-alternatives',city:'Boston, MA',preferences:[pref('Not just food.')],only:['cafe','cafe2','food'],min:2,max:2,noPick:true,verify:'alternatives'},
  {id:'firm-food-exclusion',city:'Chicago, IL',preferences:[pref('Not just food, please.',true)],only:['cafe','food'],max:0},
  {id:'open-ended',city:'Austin, TX',preferences:[pref('Something fun, under the limit, open to ideas.')],min:3},
  {id:'museum-specific',city:'Boston, MA',preferences:[pref('Must be a museum.',true,true)],expected:'museum',forbid:['cafe','park','arcade'],min:1},
  {id:'history-specific',city:'Philadelphia, PA',preferences:[pref('Must be a history museum.',true,true)],expected:'museum',max:1,verify:'history'},
  {id:'history-flexible',city:'Brooklyn, NY',preferences:[pref('Maybe a history museum, open to other ideas.',false,true)],expected:'museum',verify:'history'},
  {id:'creative',city:'Portland, OR',preferences:[pref('Maybe something creative, not just food.')],expected:'gallery',forbid:['cafe','restaurant'],min:2},
  {id:'arcade',city:'Seattle, WA',preferences:[pref('Must be an arcade.',true,true)],expected:'arcade',max:1},
  {id:'escape',city:'Denver, CO',preferences:[pref('Escape room only.',true,true)],expected:'escape-room',caps:[30,30],max:1},
  {id:'cinema',city:'Dallas, TX',preferences:[pref('Let’s go to a cinema.',false,true)],expected:'cinema',max:1},
  {id:'aquarium',city:'Baltimore, MD',preferences:[pref('Aquarium.',true,true)],expected:'aquarium',caps:[25,30],max:1},
  {id:'planetarium',city:'Minneapolis, MN',preferences:[pref('Planetarium.',true,true)],expected:'planetarium',max:1},
  {id:'climbing',city:'Boulder, CO',preferences:[pref('Climbing.',true,true)],expected:'climbing',max:1},
  {id:'outdoor',city:'Phoenix, AZ',preferences:[pref('Park.',true,true)],expected:'park',max:1},
  {id:'firm-indoor',city:'Buffalo, NY',preferences:[pref('We must stay indoors.',true)],forbid:['park'],min:2},
  {id:'no-museum',city:'Providence, RI',preferences:[pref('No museums.',true,true)],forbid:['museum'],min:2},
  {id:'quiet',city:'Ann Arbor, MI',preferences:[pref('Quiet would be nice but I am flexible.')],expected:'gallery',min:2},
  {id:'novelty',city:'Nashville, TN',preferences:[pref('Hidden gems, somewhere unique.')],min:2},
  {id:'compatible-caps',city:'Raleigh, NC',preferences:[pref('Bowling.',true,true)],expected:'bowling',caps:[25,20],verify:'admission'},
  {id:'incompatible-spending-bounds',city:'Columbus, OH',preferences:[pref('Museum.',true,true)],minimum:30,max:0},
  {id:'over-cap',city:'Sacramento, CA',preferences:[pref('Museum.',true,true)],only:['expensive'],max:0},
  {id:'fees-unknown',city:'St. Louis, MO',preferences:[pref('Museum.',true,true)],only:['history'],expected:'museum',verify:'admission'},
  {id:'holiday-hours',city:'New York, NY',preferences:[pref('Museum.',true,true)],only:['history'],expected:'museum',verify:'holiday'},
  {id:'age-incompatible',city:'Charlotte, NC',preferences:[pref('Arcade.',true,true),pref('A 12-year-old is coming.',true)],only:['arcade'],max:0},
  {id:'age-unknown',city:'Madison, WI',preferences:[pref('Cinema.',true,true),pref('A 12-year-old is coming.',true)],expected:'cinema',verify:'unknown-price'},
  {id:'duplicates',city:'Columbus, OH',preferences:[pref('Coffee.',true,true)],only:['cafe','cafe2'],max:1,min:1,verify:'duplicates',noPick:true},
  {id:'missing-area',city:'Boston, MA',preferences:[pref('Maybe a museum.')],area:'missing'},
  {id:'ambiguous-area',city:'Springfield',preferences:[pref('Something indoors.')],area:'ambiguous'},
  {id:'same-person-correction',city:'Pittsburgh, PA',preferences:[pref('Museum.',true,true)],timing:'correction',expected:'museum'},
  {id:'different-person-conflict',city:'Orlando, FL',preferences:[pref('Museum.',true,true)],timing:'conflict'},
  {id:'partial-provider',city:'Atlanta, GA',preferences:[pref('Open to ideas, not just food.')],failure:'partial',min:1},
  {id:'all-provider-failure',city:'Detroit, MI',preferences:[pref('Open to ideas.')],failure:'all'},
];
