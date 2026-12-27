"""Which graphics card a check runs on, by the name that WebGL gives. On a real one nothing is let through; computers without one get what they can do."""
import re
LOOK="const g=document.createElement('canvas').getContext('webgl2'); if(!g) return 'none'; const n=g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL); g.getExtension('WEBGL_lose_context')?.loseContext(); return n"
def kind(name):
    """`software`: drawn by the processor. There WebGPU draws too, but is black in pictures. `virtual`: the slow card of a virtual computer. Else `real`."""
    return 'software' if re.search(r'swiftshader|llvmpipe|softpipe|software|basic render',name,re.I) else 'virtual' if re.search(r'paravirtual|virtio|virgl|vmware|svga3d|parallels|virtualbox',name,re.I) else 'real'
def least(card,real):
    """The fewest pictures a second that are enough, where `real` are on a real card."""
    return {'software':1,'virtual':5}.get(card,real)
