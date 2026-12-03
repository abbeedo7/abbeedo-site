#import <UIKit/UIKit.h>
NS_ASSUME_NONNULL_BEGIN
@interface VLCBridge : NSObject
@property(nonatomic,readonly) UIView *surface;
@property(nonatomic,readonly) BOOL active;
@property(nonatomic,readonly) BOOL failed;
@property(nonatomic,readonly) BOOL finished;
@property(nonatomic,readonly) double elapsed;
@property(nonatomic,readonly) double duration;
@property(nonatomic,readonly) NSArray<NSString *> *audioNames;
@property(nonatomic,readonly) NSArray<NSString *> *subtitleNames;
- (void)load:(NSURL *)url buffer:(double)seconds;
- (void)stop;
- (void)resume;
- (void)pause;
- (void)seek:(double)seconds;
- (void)setSpeed:(double)value;
- (void)chooseAudio:(NSInteger)index;
- (void)chooseSubtitle:(NSInteger)index;
@end
NS_ASSUME_NONNULL_END

