import sys, os, json, warnings
from PIL import Image, ImageOps, ImageFilter
from collections import deque
Image.MAX_IMAGE_PIXELS = 16000000
warnings.simplefilter("error", Image.DecompressionBombWarning)
op, inp, out, arg = sys.argv[1:5]
if op == "qrcode":
    import qrcode
    qrcode.make(arg).save(out)
    sys.exit(0)
if op == "pdf":
    im = Image.open(inp)
    if im.format not in ("PNG","JPEG","WEBP","GIF","BMP","TIFF"): raise ValueError("Formato não suportado")
    im.thumbnail((3500,3500))
    bg=Image.new("RGB",im.size,"white"); rgba=im.convert("RGBA"); bg.paste(rgba,mask=rgba.getchannel("A"))
    bg.save(out,"PDF",resolution=150)
    sys.exit(0)
im=Image.open(inp)
if im.format not in ("PNG","JPEG","WEBP","GIF","BMP","TIFF"): raise ValueError("Formato não suportado")
im=ImageOps.exif_transpose(im).convert("RGBA")
if op=="cor":
    sample=im.copy();sample.thumbnail((120,120))
    bg=Image.new("RGB",sample.size,"white");bg.paste(sample,mask=sample.getchannel("A"))
    colors=bg.quantize(colors=6).convert("RGB").getcolors()
    colors=sorted(colors,reverse=True)
    print(json.dumps(["#%02X%02X%02X"%c for n,c in colors]))
    sys.exit(0)
if op=="figurinha":
    im.thumbnail((320,320)); frame=Image.new("RGBA",(320,320)); frame.paste(im,((320-im.width)//2,(320-im.height)//2));im=frame
elif op=="qualidade":
    w,h=map(int,arg.split("x"))
    if not (1<=w<=3000 and 1<=h<=3000): raise ValueError("Dimensões fora do limite")
    im=ImageOps.contain(im,(w,h),Image.Resampling.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1,percent=120,threshold=3))
elif op=="recortar":
    w,h=map(int,arg.split("x"))
    if not (1<=w<=3000 and 1<=h<=3000): raise ValueError("Dimensões fora do limite")
    im=ImageOps.fit(im,(w,h),Image.Resampling.LANCZOS)
elif op=="girar":
    im=im.rotate(int(arg),expand=True)
elif op=="removerfundo":
    # Remove contiguous flat/near-flat border backgrounds only; no AI segmentation.
    im.thumbnail((1600,1600))
    w,h=im.size; pix=im.load(); ref=pix[0,0][:3]; tol=int(arg or "40")
    seen=bytearray(w*h); q=deque()
    for x in range(w): q.append((x,0));q.append((x,h-1))
    for y in range(h): q.append((0,y));q.append((w-1,y))
    while q:
        x,y=q.popleft(); idx=y*w+x
        if seen[idx]: continue
        seen[idx]=1
        r,g,b,a=pix[x,y]
        if max(abs(r-ref[0]),abs(g-ref[1]),abs(b-ref[2]))>tol: continue
        pix[x,y]=(r,g,b,0)
        if x>0:q.append((x-1,y))
        if x+1<w:q.append((x+1,y))
        if y>0:q.append((x,y-1))
        if y+1<h:q.append((x,y+1))
elif op=="comprimir":
    im.thumbnail((1600,1600))
ext=os.path.splitext(out)[1].lower()
if ext in (".jpg",".jpeg"):
    bg=Image.new("RGB",im.size,"white");bg.paste(im,mask=im.getchannel("A"));bg.save(out,quality=72 if op=="comprimir" else 92,optimize=True)
elif ext==".webp":im.save(out,quality=70 if op=="comprimir" else 90,method=3)
elif ext==".gif":im.save(out,"GIF")
else:im.save(out,"PNG",optimize=True)
