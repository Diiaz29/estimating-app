# Makes a small throwaway project that holds only Features.swift, so the real project stays free of tests.
require 'xcodeproj'
work = ARGV.fetch(0)
project = Xcodeproj::Project.new(File.join(work, 'Features.xcodeproj'))
target = project.new_target(:ui_test_bundle, 'Features', :ios, '16.0')
target.add_file_references([project.main_group.new_file(File.expand_path('Features.swift', __dir__))])
target.build_configurations.each do |config|
  config.build_settings.merge!('PRODUCT_BUNDLE_IDENTIFIER' => 'com.spotonbid.features', 'GENERATE_INFOPLIST_FILE' => 'YES', 'SWIFT_VERSION' => '5.0', 'TEST_TARGET_NAME' => '')
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.add_test_target(target)
scheme.save_as(project.path, 'Features')
