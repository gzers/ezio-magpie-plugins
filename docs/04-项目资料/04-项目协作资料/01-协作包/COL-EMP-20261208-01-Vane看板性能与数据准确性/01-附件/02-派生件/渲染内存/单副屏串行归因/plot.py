"""Show native RSS on a shared time axis, relative to the visible end of the 12 flows."""
import gzip,json,sys
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import MultipleLocator

base=Path(sys.argv[1]); arms=[('a-os','A1 · OS only','#00766f'),('b-infra','B1 · MemoryInfra','#41568e'),('c-infra','B2 · MemoryInfra','#996213'),('d-os','A2 · OS only','#8e486a')]
fig,axes=plt.subplots(2,1,figsize=(10.6,6.1),sharex=True,layout='constrained');fig.patch.set_facecolor('#fafafb')
for ax,role,title in zip(axes,['renderer','gpu'],['Page renderer RSS (MiB)','GPU process RSS (MiB)']):
    for arm,label,color in arms:
        events=[json.loads(x) for x in (base/(arm+'-stages.jsonl')).read_text().splitlines()]; stages={x['stage']:x['ms'] for x in events if 'stage' in x};ids={x['identity']:x[role] for x in events if 'identity' in x};rows=[json.loads(x) for x in gzip.decompress((base/(arm+'-rss.jsonl.gz')).read_bytes()).splitlines()];series=[]
        for row in rows:
            if not stages['blank']<=row['ms']<=stages['end']:continue
            pid=ids['blank' if row['ms']<stages['navigation'] else 'product'];p=next((p for p in row['processes'] if p['pid']==pid),None)
            if p:series.append(((row['ms']-stages['recovery'])/60000,p['rss']/1048576))
        ax.plot(*zip(*series),lw=1.05,alpha=.88,color=color,label=label)
    ax.axvspan(-.50,0,color='#f2a95e',alpha=.12);ax.axvspan(10,15,color='#2b877b',alpha=.07);ax.axvline(0,lw=.85,color='#727885');ax.axvline(15,lw=.85,ls=':',color='#727885');ax.grid(axis='y',lw=.45,alpha=.25);ax.set_axisbelow(True);ax.set_title(title,loc='left',fontsize=11,fontweight='bold');ax.spines[['top','right']].set_visible(False)
axes[0].axhline(200,color='#757a81',lw=.75,ls='--');axes[0].axhline(300,color='#757a81',lw=.75,ls='--');axes[0].legend(loc='upper center',bbox_to_anchor=(.50,1.32),ncol=4,frameon=False,fontsize=9);axes[1].set_xlabel('Minutes relative to zero active requests   ·   shaded windows: burst and last 5 min   ·   probes after +15');axes[1].xaxis.set_major_locator(MultipleLocator(2));fig.savefig(base/'serial-rss.png',dpi=155);plt.close(fig)
