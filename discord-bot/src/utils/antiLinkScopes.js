// Pure scope resolution, using Discord channel type numbers (v10).
export const ids=value=>[...new Set(String(value??'').split(',').map(s=>s.trim()).filter(s=>/^\d{17,20}$/.test(s)))];
const matches=(value,id)=>!!id&&ids(value).includes(String(id));
const threads=new Set([10,11,12]);
const forums=new Set([15,16]);
export function channelException(message,cfg){
 const ch=message.channel,channelId=message.channelId??ch?.id;
 if(matches(cfg.antiLinkAllowedChannels,channelId))return true;
 if(cfg.partnerChannel&&cfg.partnerChannel===channelId)return true;
 if(!ch)return false;
 const thread=threads.has(ch.type)||ch.isThread?.()===true;
 const parent=thread?(ch.parent??message.guild?.channels?.cache?.get(ch.parentId)):null;
 const host=thread?parent:ch;
 // A parent text-channel exception covers its threads; a forum exception
 // covers every post and reply, including newly created posts.
 if(thread&&matches(cfg.antiLinkAllowedChannels,ch.parentId))return true;
 if(thread&&cfg.partnerChannel&&cfg.partnerChannel===ch.parentId)return true;
 if(host&&forums.has(host.type)&&matches(cfg.antiLinkAllowedForums,host.id))return true;
 // Even when Discord has not cached the parent, the explicit forum ID remains safe.
 if(thread&&!parent&&matches(cfg.antiLinkAllowedForums,ch.parentId))return true;
 const category=host?.parentId;
 return matches(cfg.antiLinkAllowedCategories,category);
}
export const scopes={
 categories:{field:'antiLinkAllowedCategories',label:'Categorias',types:[4]},
 forums:{field:'antiLinkAllowedForums',label:'Fóruns e mídia',types:[15,16]},
 channels:{field:'antiLinkAllowedChannels',label:'Canais individuais',types:[0,5,2,13,10,11,12]},
 roles:{field:'antiLinkAllowedRoles',label:'Cargos'}
};
export function changeIds(current,selected,operation){const set=new Set(ids(current));for(const id of ids(selected.join(','))){if(operation==='add')set.add(id);else if(operation==='remove')set.delete(id);}return [...set].join(',')||null;}
