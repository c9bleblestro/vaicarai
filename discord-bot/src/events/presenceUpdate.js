import {observePresence} from '../utils/soundPresence.js';
export default {name:'presenceUpdate',async execute(oldPresence,newPresence){await observePresence(newPresence);}};
