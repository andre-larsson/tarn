# The logbook's pages and the letter: pencil drawings made from the game's own fish, and his handwriting, in Swedish.
# Needs Pillow and the font Z003 (fonts-urw-base35). Started by tools/render/story.mjs.
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import numpy as np
ROOT=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','..')); R=ROOT+'/assets-src/raw/'; O=ROOT+'/assets-src/render/story/pages/'; os.makedirs(O,exist_ok=True)
F=lambda s: ImageFont.truetype('/usr/share/fonts/opentype/urw-base35/Z003-MediumItalic.otf',s)
W,H=1000,1300; rng=np.random.default_rng(3)
def paper(seed):
    r=np.random.default_rng(seed); n=np.array(Image.fromarray((r.random((40,30))*255).astype(np.uint8)).resize((W,H),3),float)/255; f=r.random((H,W)); y,x=np.mgrid[0:H,0:W]; e=np.minimum(np.minimum(x,W-x),np.minimum(y,H-y))/90.; e=np.clip(e,0,1)
    a=np.array([226,208,170.])[None,None]*(0.93+.07*n+.02*f)[...,None]*(0.86+.14*e)[...,None]; im=Image.fromarray(a.clip(0,255).astype(np.uint8)); d=ImageDraw.Draw(im)
    for q in range(200,H-60,62): d.line([(60,q),(W-60,q)],fill=(170,160,150),width=2)
    return im
def pencil(name,w):
    im=Image.open(R+f'f_{name}.png').convert('RGB'); a=np.array(im,float); m=(np.minimum(a[...,0],a[...,2])-a[...,1])<8+0*a[...,0]; ys,xs=np.where(m); im=im.crop((xs.min(),ys.min(),xs.max(),ys.max())); m=Image.fromarray((m*255).astype(np.uint8)).crop((xs.min(),ys.min(),xs.max(),ys.max())); h=int(w*im.size[1]/im.size[0]); im=im.resize((w,h),1); m=m.resize((w,h),1)
    g=np.array(im.convert('L'),float); b=np.array(im.convert('L').filter(ImageFilter.GaussianBlur(9)),float); line=np.clip((b-g)/46,0,1); y,x=np.mgrid[0:h,0:w]; hatch=(np.sin((x+y*.8)*.75)>.1)*np.clip((120-b)/110,0,1)*.55
    mm=np.array(m,float)/255; edge=np.clip(mm-np.array(m.filter(ImageFilter.MinFilter(7)),float)/255,0,1); k=np.clip(line+hatch,0,1)*mm+edge; return np.clip(k,0,1)*(0.75+.25*np.random.default_rng(1).random((h,w)))
def write(im,x,y,lines,s=58,c=(42,40,72),dy=62):
    d=ImageDraw.Draw(im)
    for i,l in enumerate(lines): d.text((x+rng.integers(-5,6),y+i*dy+rng.integers(-3,4)),l,font=F(s),fill=c)
    return im
def fish(im,name,y,w=860):
    k=pencil(name,w); a=np.array(im,float); h=k.shape[0]; x=(W-w)//2; a[y:y+h,x:x+w]=a[y:y+h,x:x+w]*(1-k[...,None]*.88)+np.array([48,42,40.])*k[...,None]*.88; return Image.fromarray(a.astype(np.uint8))
T={'perch':('Abborre',['Alltid vid bryggan, i dagsljus.','Spinnare i jämn takt, och ett ryck','då och då så att den blir arg.']),'roach':('Mört',['Flöte och mask, där det är grunt.','Den nafsar först.']),'bream':('Braxen',['Utanför södra stranden, över dy.','Tung som en blöt rock','och ungefär lika livlig.']),'tench':('Sutare',['Vid näckrosorna, före middag.','Sitt still, om du kan.']),'trout':('Öring',['Där ån rinner ut.','Bäst tidigt, sent eller i regn.','Sänk spöet när den hoppar,','eller säg adjö.']),'pike':('Gädda',['Står i vassen, i nordväst.','Veva, stanna, veva.','Den tar när du stannar.']),'zander':('Gös',['Ta båten till mitten.','Pilka vid botten: lyft,','låt falla, lyft igen.'])}
for i,(n,(sv,l)) in enumerate(T.items()): im=paper(i); im=fish(im,n,330); im=write(im,90,120,[f'{i+1}. {sv}'],92); im=write(im,90,820,l); im.save(O+n+'.png')
im=paper(9); im=write(im,90,120,['8.'],92); im=write(im,110,480,['Gammelgäddan.','Hon har mitt','röda skeddrag.'],118,dy=140); im.save(O+'berta.png')
im=Image.new('RGB',(W,H),(236,230,214)); im=write(im,80,230,['Fyll boken, Linda.','Och hitta mitt','röda skeddrag.'],128,(30,34,60),190); im.save(O+'letter.png')
