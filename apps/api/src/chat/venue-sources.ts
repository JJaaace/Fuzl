// Public branch evidence from hosted acceptance. Keep rows tied to provider
// identity, listing geometry and the exact venue source.
const checkedOn = '2026-12-16';
const directions = 'https://revolutionaryspaces.org/visit/directions-and-parking/';
const admission = { amount: 18, currency: 'USD', coverage: 'admission-only', checkedOn, url: 'https://revolutionaryspaces.org/visit/museum-admission/' };
const publishedHours={start:'10:00',end:'17:00',closedWeekdays:[],timeZone:'America/New_York',checkedOn,url:'https://revolutionaryspaces.org/visit/hours/'};
export const reviewedVenueSources = [
  {
    id: '5169b1e98dadc351c059e6d7d9e0ea2d4540f00102f90143cac3010000000092030f4f6c6420537461746520486f757365',
    name: 'Old State House', address: 'Old State House, 208 Washington Street, Boston, MA 02109, United States of America',
    lat: 42.3587306, lon: -71.0574681,
    historyMuseum: { checkedOn:'2026-12-18', url: 'https://revolutionaryspaces.org/discover/old-state-house/' },
    visitor: { address: '206 Washington Street, Boston, MA 02109', url: directions, checkedOn },
    price: admission,
    hours:publishedHours,
    photo: {
      image: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Old_State_House%2C_Boston%2C_MA.jpg',
      source: 'https://commons.wikimedia.org/wiki/File:Old_State_House,_Boston,_MA.jpg',
      credit: 'Francesca.hyanna19', license: 'CC BY-SA 4.0',
    },
  },
  {
    id: '518409c76dbcc351c059af167bd9b12d4540f00102f901caf8c301000000009203174f6c6420536f757468204d656574696e6720506c616365',
    name: 'Old South Meeting Place', address: 'Old South Meeting Place, 2 Milk Street, Boston, MA 02108, United States of America',
    lat: 42.3569904, lon: -71.0583838,
    historyMuseum: { checkedOn:'2026-12-18', url: 'https://revolutionaryspaces.org/discover/old-south-meeting-house/' },
    visitor: { address: '310 Washington Street, Boston, MA 02108', url: directions, checkedOn },
    price: admission,
    hours:publishedHours,
    photo: {
      image: 'https://upload.wikimedia.org/wikipedia/commons/0/00/Old_South_Meeting_House_in_Boston_MA.jpg',
      source: 'https://commons.wikimedia.org/wiki/File:Old_South_Meeting_House_in_Boston_MA.jpg',
      credit: 'Swampyank', license: 'CC BY-SA 3.0',
    },
  },
  {
    id: '51000cba7397c351c0593baea12f182e4540f00103f90125e6eb150000000092032e416e6369656e7420616e6420486f6e6f7261626c6520417274696c6c65727920436f6d70616e79204d757365756d',
    name: 'Ancient and Honorable Artillery Company Museum',
    address: 'Ancient and Honorable Artillery Company Museum, 1 Faneuil Hall Square, Boston, MA 02109, United States of America',
    lat: 42.3601131, lon: -71.0561189,
    hours: { closedWeekdays: [0, 6], timeZone: 'America/New_York', checkedOn, url: 'https://www.ahac.us.com/' },
  },
  {
    id: '51e9e977a007c054c05924b5d34e33fb4340f00102f901bd6238240000000092030b54696d20486f72746f6e73',
    name: 'Tim Hortons', address: 'Tim Hortons, 2 East Broad Street, Columbus, OH 43215, United States of America',
    lat: 39.9624921, lon: -83.0004614,
    // Local closure reporting is corroborated by the current occupant at the exact address.
    operating: { status: 'closed', checkedOn: '2027-01-01', reviewOn: '2027-04-01', url: 'https://columbusunderground.com/tim-hortons-closes-at-broad-high-sp1/' },
  },
  {
    id: '5112834d5d12c054c059bdbb391520fb4340f00102f9018e9acd240000000092030543696e636f',
    name: 'Cinco', address: 'Cinco, 1 South High Street, Columbus, OH 43215, United States of America',
    lat: 39.9619205, lon: -83.0011153,
    // The operator and independent reporting both describe the move. The old
    // listing does not inherit the replacement's name, coordinates or details.
    operating: { status: 'relocated', checkedOn: '2027-01-01', reviewOn: '2027-04-01', url: 'https://www.cinco-mas.com/our-story' },
  },
];
