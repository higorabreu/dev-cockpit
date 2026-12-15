# python3 sheet.py out.jpg cols width img... : contact sheet with the index drawn on each tile
import sys
from PIL import Image, ImageDraw
out, cols, width, files = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
ims = [Image.open(f).convert('RGB') for f in files]
h = int(ims[0].height * width / ims[0].width)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * width, rows * h), 'black')
for i, im in enumerate(ims):
    x, y = (i % cols) * width, (i // cols) * h
    sheet.paste(im.resize((width, h)), (x, y))
    ImageDraw.Draw(sheet).text((x + 6, y + 4), str(i), fill='yellow')
sheet.save(out, quality=88)
