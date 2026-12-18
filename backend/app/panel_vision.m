// One crop per request. Keep Vision local and release image buffers between panels.
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
int main(int argc, const char *argv[]) {
    if (argc != 2) return 1;
    @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithURL:url options:@{}];
        VNRecognizeTextRequest *ocr = [VNRecognizeTextRequest new];
        ocr.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
        if (@available(macOS 13.0, *)) ocr.automaticallyDetectsLanguage = YES;
        VNClassifyImageRequest *objects = [VNClassifyImageRequest new];
        NSMutableArray *lines = [NSMutableArray array], *tags = [NSMutableArray array];
        if (![handler performRequests:@[ocr] error:nil]) return 2;
        for (VNRecognizedTextObservation *line in ocr.results) {
            VNRecognizedText *text = [line topCandidates:1].firstObject;
            if (text.confidence >= 0.35) [lines addObject:text.string];
        }
        [handler performRequests:@[objects] error:nil];
        for (VNClassificationObservation *item in objects.results) {
            if (item.confidence < 0.15 || tags.count >= 12) break;
            [tags addObject:item.identifier];
        }
        NSData *data = [NSJSONSerialization dataWithJSONObject:@{@"text":[lines componentsJoinedByString:@" "], @"tags":tags} options:0 error:nil];
        [[NSFileHandle fileHandleWithStandardOutput] writeData:data];
    }
    return 0;
}
