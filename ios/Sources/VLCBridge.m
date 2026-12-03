#import "VLCBridge.h"
#import <MobileVLCKit/MobileVLCKit.h>

@implementation VLCBridge {
    VLCMediaPlayer *_player;
    UIView *_surface;
}
- (instancetype)init {
    if ((self = [super init])) {
        _surface = [[UIView alloc] init];
        _surface.backgroundColor = UIColor.blackColor;
        _player = [[VLCMediaPlayer alloc] init];
    }
    return self;
}
- (UIView *)surface { return _surface; }
- (void)load:(NSURL *)url buffer:(double)seconds {
    [_player stop];
    _player.drawable = _surface;
    VLCMedia *media = [VLCMedia mediaWithURL:url];
    [media addOption:[NSString stringWithFormat:@":network-caching=%ld",(long)(seconds * 1000)]];
    _player.media = media;
    [_player play];
}
- (BOOL)active { return _player.isPlaying; }
- (BOOL)failed { return _player.state == VLCMediaPlayerStateError; }
- (BOOL)finished { return _player.state == VLCMediaPlayerStateEnded; }
- (double)elapsed { return MAX(0,_player.time.intValue / 1000.0); }
- (double)duration { return MAX(0,_player.media.length.intValue / 1000.0); }
- (NSArray *)audioNames { return _player.audioTrackNames ?: @[]; }
- (NSArray *)subtitleNames { return _player.videoSubTitlesNames ?: @[]; }
- (void)chooseAudio:(NSInteger)i { if (i >= 0 && i < _player.audioTrackIndexes.count) _player.currentAudioTrackIndex = [_player.audioTrackIndexes[i] intValue]; }
- (void)chooseSubtitle:(NSInteger)i { if (i >= 0 && i < _player.videoSubTitlesIndexes.count) _player.currentVideoSubTitleIndex = [_player.videoSubTitlesIndexes[i] intValue]; }
- (void)stop { [_player stop]; _player.drawable = nil; }
- (void)resume { [_player play]; }
- (void)pause { [_player pause]; }
- (void)seek:(double)seconds { _player.time = [VLCTime timeWithInt:(int)(MAX(0,seconds)*1000)]; }
- (void)setSpeed:(double)value { _player.rate = (float)value; }
@end

